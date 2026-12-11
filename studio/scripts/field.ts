// Builds a season's field for the field widget: its 3D model from FIRST's field CAD, and its 2D image from a top-down
// render, written beside its module in `src/widgets/field/seasons/`, which the app finds on its own.
//
//   pnpm field <year> [--step <path>] [--image <path>]
//
// Each is optional, so 3D can ship before 2D. Kickoff checklist for a new season:
// 1. Copy last season's module to `<year>.ts`. Set the field's size and AprilTag layout from WPILib's layout JSON, or
//    leave the layout `undefined` until WPILib publishes it, which builds the model without tags. Add the year to the
//    field widget's Season option in `src/widgets/widget-info.ts` and make it the default. Set the driver stations and
//    whether the field is mirrored from the game manual, the next step checks them against the CAD.
// 2. Download FIRST's field STEP file (unzip it if it's zipped) and run with `--step`. It lists the CAD's assemblies
//    by what they became, fix the module's part names until the carpet, perimeter, game pieces, and hidden parts are
//    right. FIRST's CADs often color tape and game pieces wrong, see `allianceTape` and game pieces' `color`. It fails if the model's tags don't line up with WPILib's or it's over its size budget.
// 3. Once there's a top-down render, measure its boundary in pixels, set it in the module, and run with `--image`.
//    Check the edges preview it writes: the lines must sit on the inside faces of the walls and guardrails.
// 4. Look at both in Studio, then rerun with the layout once it's out.
//
// The model is written in WPILib 2026's field coordinates: meters, origin at the blue alliance wall's corner on the
// scoring table side, +X toward red, +Z up. Fasteners and other small hardware are removed, the rest is simplified and
// compressed, and the staged game pieces and the field's perimeter are each put under one node so the widget can hide
// them or make them see-through. The image is turned so blue is on the left and cropped to the field and its margin.
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import {
	type Document,
	getBounds,
	type mat4,
	type Material,
	type Mesh,
	type Node,
	NodeIO,
	type Primitive,
} from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import {
	dedup,
	instance,
	join,
	meshopt,
	prune,
	quantize,
	simplifyPrimitive,
	transformMesh,
	weld,
} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { IcosahedronGeometry } from 'three';
import * as z from 'zod';
import { fieldMargin, type Season } from '../src/widgets/field/seasons/season.ts';

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: { step: { type: 'string' }, image: { type: 'string' } },
});
const year = positionals[0];
if (year === undefined || !/^\d{4}$/u.test(year) || (values.step === undefined && values.image === undefined)) {
	throw new Error('Usage: pnpm field <year> [--step <path>] [--image <path>]');
}
const season = z
	.object({ default: z.custom<Season>() })
	.parse(await import(`../src/widgets/field/seasons/${year}.ts`)).default;
const seasons = new URL('../src/widgets/field/seasons/', import.meta.url);
/** Where previews to check by eye are written */
const previews = joinPath(tmpdir(), `doglog-field-${year}`);
await mkdir(previews, { recursive: true });

/** Each file's limit as downloaded, see the performance spec's light 3D field */
const modelBudget = 1024 * 1024;
const imageBudget = 1024 * 1024;

/** Node holding the staged game pieces, see `stagedGamePiecesNode` in `@/three/field-scene`. three.js replaces spaces in names. */
const stagedGamePiecesNode = 'StagedGamePieces';
/** Node holding the field's perimeter, which the widget can make see-through, see `fieldBorderNode` in `@/three/field-scene` */
const fieldBorderNode = 'FieldBorder';
/** Game pieces' meshes are named with this, so they can be found after instancing */
const gamePieceMesh = 'Game piece';
/**
 * Too small to see on the field, and most of the model's triangles: fasteners by name, McMaster-Carr part number, or
 * thread size, ex. `pem_clinchnut_.25_20_.054`. Names separate words with `_` too, so `\b` doesn't find them.
 */
const hardware =
	/(?<![a-z])(?:pem|screw|bolt|nut|nylock|clinchnut|rivnut|teenut|washer|rivet|bearing|spacer|standoff|insert|pin|zip ?tie|cable tie|grommet|clip|pulley|gear|sprocket|belt|hex bore)(?![a-z])|^REV-|^WCP-|^\d+\/\d+-\d+|^#\d+-\d+|(?<![\da-z])9\d{4}A\d+(?!\d)|[\s_]\.\d+_\d+(?:[\s_]|$)/iu;
/**
 * Meters that tape and other parts lying flat on the carpet are lifted by. They're modeled a fraction of a millimeter
 * thick, less than the depth buffer and the compressed model can tell apart from the carpet, so they'd flicker into it.
 */
const floorLift = 0.005;
/** Tape over the carpet's seams is crossed by the field's lines, so it's lifted less to stay under them */
const seamLift = 0.003;
/**
 * Stickers a fraction of a millimeter off the parts they're on, in any direction, so they're drawn as decals instead of
 * lifted, see `FieldModel` in `@/three/field-scene`
 */
const decal = /vinyl/iu;
/** Parts no taller than this many meters above the carpet are lying flat on it */
const flatHeight = 0.001;
/** The 2D field's background, see `fieldBackground` in `@/widgets/field/geometry` */
const carpetColor: Color = [0x6f / 255, 0x6f / 255, 0x6f / 255];
/** Opacity of the parts `CadParts.clear` matches, what CADs that keep transparency give polycarbonate */
const clearOpacity = 0.1;
/** Opacity of the parts `CadParts.netting` matches, which the CAD draws as solid sheets */
const nettingOpacity = 0.3;
/** Meters the simplified model can move from the CAD, too little to see on the field */
const simplifyError = 0.003;
/** Spherical game pieces are drawn as these spheres, so they can share one mesh */
const sphereDetail = 2;
/** Mean meters the CAD's AprilTags can be from WPILib's, more means the model is placed wrong */
const maxTagError = 0.05;
/** Meters the module's driver stations can be from the CAD's */
const maxDriverStationError = 0.05;
/** FIRST's driver station base, the same part in every season's CAD, once for each driver station */
const driverStationPart = /^FE-00004-01(?:\D|$)/u;

type Color = readonly [number, number, number];
type Cad = NonNullable<Season['cad']>;

const layoutSchema = z.object({
	tags: z.array(
		z.object({
			ID: z.number(),
			pose: z.object({
				translation: z.object({ x: z.number(), y: z.number(), z: z.number() }),
				rotation: z.object({ quaternion: z.object({ W: z.number(), X: z.number(), Y: z.number(), Z: z.number() }) }),
			}),
		}),
	),
	field: z.object({ length: z.number(), width: z.number() }),
});

/** WPILib's layout for the season, `undefined` until it's published */
async function aprilTagLayout() {
	if (season.aprilTagLayout === undefined) {
		console.warn('No AprilTag layout yet, leaving out the AprilTags');
		return undefined;
	}
	const layout = layoutSchema.parse(await (await fetch(season.aprilTagLayout)).json());
	if (Math.abs(layout.field.length - season.length) > 0.001 || Math.abs(layout.field.width - season.width) > 0.001) {
		throw new Error(
			`The season's field is ${season.length} × ${season.width} m, WPILib's layout says ${layout.field.length} × ${layout.field.width} m`,
		);
	}
	return layout;
}

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
	.registerExtensions(ALL_EXTENSIONS)
	.registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

function linearChannel(value: number): number {
	return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** STEP colors are sRGB, glTF's are linear */
function linear([red, green, blue]: Color): Color {
	return [linearChannel(red), linearChannel(green), linearChannel(blue)];
}

/** An sRGB hex color, ex. `#43b1a4`, as a linear color */
function linearHex(hex: string): Color {
	const [red = 0, green = 0, blue = 0] = [1, 3, 5].map(
		(start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255,
	);
	return linear([red, green, blue]);
}

/**
 * The colors CAD tools give aluminum, as sRGB hex. They're how bare metal looks lit, but STEP files don't keep that it's
 * metal, and drawn matte they're near white, so they're replaced with `aluminumColor`.
 */
const aluminumColors = ['#e5eaed', '#cad1ee', '#e6e6e6'].map((hex) => linearHex(hex));
/** Aluminum's gray on the field, drawn matte like everything else */
const aluminumColor = linearHex('#9ea3a8');

function kilobytes(bytes: number): string {
	return `${Math.round(bytes / 1024)} KB`;
}

/** Every node with a mesh, and the names of it and its parents */
function parts(document: Document): { node: Node; names: string[] }[] {
	const found: { node: Node; names: string[] }[] = [];
	const visit = (node: Node, names: string[]) => {
		const path = [...names, node.getName()];
		if (node.getMesh()) {
			found.push({ node, names: path });
		}
		for (const child of node.listChildren()) {
			visit(child, path);
		}
	};
	for (const node of document.getRoot().listScenes()[0]!.listChildren()) {
		visit(node, []);
	}
	return found;
}

/** Alliance tape's colors, as sRGB hex, see `CadParts.allianceTape` */
const allianceRed = '#ff0000';
const allianceBlue = '#0000ff';
/** An alliance in a part's name, ex. `Tape_GridFront_Red` */
const allianceName = /(?:^|[^a-z])(red|blue)(?:[^a-z]|$)/iu;

function isGamePiece(cad: Cad, names: readonly string[]) {
	return cad.gamePieces.find(({ part }) => names.some((name) => part.test(name)));
}

/**
 * Converts the STEP file into a GLB with native OpenCascade, which takes seconds instead of the WebAssembly build's
 * minutes, and turns it so +Z is up and the field is along X
 */
async function convert(step: string): Promise<Document> {
	const directory = await mkdtemp(joinPath(tmpdir(), 'field-'));
	try {
		const converted = joinPath(directory, 'field.glb');
		execFileSync(
			'uv',
			[
				'run',
				'--locked',
				'--project',
				fileURLToPath(new URL('field3d', import.meta.url)),
				fileURLToPath(new URL('field3d/step_to_glb.py', import.meta.url)),
				step,
				converted,
			],
			{ stdio: 'inherit' },
		);
		const document = await io.read(converted);
		const scene = document.getRoot().listScenes()[0]!;
		// The field is the thinnest along its up axis, and longest along its length
		const { min, max } = getBounds(scene);
		const size = [0, 1, 2].map((axis) => max[axis]! - min[axis]!);
		const up = size.indexOf(Math.min(...size));
		const half = Math.SQRT1_2;
		const upright = document
			.createNode('Upright')
			.setRotation(up === 0 ? [0, -half, 0, half] : up === 1 ? [half, 0, 0, half] : [0, 0, 0, 1]);
		// Sizes along X and Y once it's upright
		const xSize = up === 0 ? size[2]! : size[0]!;
		const ySize = up === 1 ? size[2]! : size[1]!;
		const turned = document
			.createNode('Along X')
			.setRotation(ySize > xSize ? [0, 0, half, half] : [0, 0, 0, 1])
			.addChild(upright);
		for (const node of scene.listChildren()) {
			upright.addChild(node);
		}
		scene.addChild(turned);
		console.log(`The CAD's +${'XYZ'[up]} is up${ySize > xSize ? ', turned it to put the field along X' : ''}`);
		return document;
	} finally {
		await rm(directory, { recursive: true });
	}
}

/**
 * Moves a part's placement into its own copy of its mesh's vertices, so it can be measured and regrouped. Its node is
 * left without a transform, for its new parent.
 */
function bake(document: Document, node: Node): Mesh {
	const world = node.getWorldMatrix();
	const mesh = document.createMesh(node.getMesh()!.getName());
	for (const primitive of node.getMesh()!.listPrimitives()) {
		mesh.addPrimitive(primitive.clone());
	}
	transformMesh(mesh, world);
	node.setMesh(mesh).setMatrix(identity);
	return mesh;
}

const identity: mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** The bounds of a mesh's vertices */
function meshBounds(mesh: Mesh): { min: number[]; max: number[] } {
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (const primitive of mesh.listPrimitives()) {
		const box = bounds(primitive);
		for (let axis = 0; axis < 3; axis++) {
			min[axis] = Math.min(min[axis]!, box.min[axis]!);
			max[axis] = Math.max(max[axis]!, box.max[axis]!);
		}
	}
	return { min, max };
}

/** The bounds of a primitive's vertices */
function bounds(primitive: Primitive): { min: number[]; max: number[] } {
	const positions = primitive.getAttribute('POSITION')!;
	return { min: positions.getMin([]), max: positions.getMax([]) };
}

/** A sphere 1 m across, with smooth normals */
function sphereMesh(document: Document, material: Material): Mesh {
	const geometry = new IcosahedronGeometry(0.5, sphereDetail);
	const buffer = document.getRoot().listBuffers()[0]!;
	const position = geometry.getAttribute('position').array;
	const normals = Float32Array.from(position, (value) => value * 2);
	return document.createMesh(`${gamePieceMesh}: sphere`).addPrimitive(
		document
			.createPrimitive()
			.setAttribute(
				'POSITION',
				document.createAccessor().setType('VEC3').setArray(Float32Array.from(position)).setBuffer(buffer),
			)
			.setAttribute('NORMAL', document.createAccessor().setType('VEC3').setArray(normals).setBuffer(buffer))
			.setMaterial(material),
	);
}

/** Where the CAD's AprilTag stickers and driver stations are, and which parts went where, see `regroup()` */
type Regrouped = { tags: number[][]; stations: number[][]; turned: boolean };

/**
 * Moves the model's parts under a field node, a field border node, and a staged game pieces node, without hardware or
 * hidden parts, in field coordinates. The CAD is centered on the field, so the root node only moves it into place.
 */
function regroup(document: Document, cad: Cad): Regrouped {
	const scene = document.getRoot().listScenes()[0]!;
	// CAD colors are base colors of matte parts, glTF materials default to metal
	for (const material of document.getRoot().listMaterials()) {
		material.setMetallicFactor(0);
		const color = material.getBaseColorFactor();
		// See-through parts in the same color are clear plastic, ex. 2026's driver station acrylic
		if (
			material.getAlphaMode() === 'OPAQUE' &&
			aluminumColors.some((metal) => metal.every((channel, i) => Math.abs(channel - color[i]!) < 0.002))
		) {
			material.setBaseColorFactor([...aluminumColor, color[3]]);
		}
	}
	const field = document.createNode('Field');
	const staged = document.createNode(stagedGamePiecesNode);
	const border = document.createNode(fieldBorderNode);
	// Drawn without lighting, so it's the same gray as the 2D field's background
	const carpetMaterial = document
		.createMaterial('Carpet')
		.setBaseColorFactor([...linear(carpetColor), 1])
		.setExtension('KHR_materials_unlit', document.createExtension(KHRMaterialsUnlit).createUnlit());
	// Decals keep their own materials, so they aren't joined with parts of the same color that aren't decals
	const decalMaterials = new Map<Material, Material>();
	const decalMaterial = (material: Material) => {
		let found = decalMaterials.get(material);
		if (!found) {
			found = material.clone().setExtras({ decal: true });
			decalMaterials.set(material, found);
		}
		return found;
	};
	/**
	 * See-through copies of the materials of parts `CadParts.clear` and `CadParts.netting` match, by opacity, other parts
	 * keep theirs
	 */
	const seeThroughMaterials = new Map<Material, Map<number, Material>>();
	const seeThroughMaterial = (material: Material, opacity: number) => {
		const copies = seeThroughMaterials.get(material) ?? new Map<number, Material>();
		seeThroughMaterials.set(material, copies);
		let found = copies.get(opacity);
		if (!found) {
			found = material.clone().setAlpha(opacity).setAlphaMode('BLEND');
			copies.set(opacity, found);
		}
		return found;
	};
	/** Materials by color, see `CadParts.colors` and `CadParts.gamePieces` */
	const recoloredMaterials = new Map<string, Material>();
	const recolored = (color: string) => {
		let material = recoloredMaterials.get(color);
		if (!material) {
			material = document
				.createMaterial(color)
				.setBaseColorFactor([...linearHex(color), 1])
				.setMetallicFactor(0);
			recoloredMaterials.set(color, material);
		}
		return material;
	};
	let sphere: Mesh | undefined;
	const tags: number[][] = [];
	const stations: number[][] = [];
	/** Parts in each group, by the assembly under the CAD's root they're in, so the part names can be checked */
	const sorted = new Map<string, Map<string, number>>();
	const sort = (group: string, names: readonly string[]) => {
		const assembly = names[1] ?? names[0]!;
		const counts = sorted.get(group) ?? new Map<string, number>();
		counts.set(assembly, (counts.get(assembly) ?? 0) + 1);
		sorted.set(group, counts);
	};
	let redX = 0;
	let blueX = 0;
	/** Tape colored after the CAD is placed, by the alliance in its name or the half of the field it's in, at `x` */
	const allianceTape: { node: Node; alliance: 'red' | 'blue' | undefined; x: number }[] = [];
	// Skipping the nodes `convert()` turned the CAD with
	for (const { node, names: path } of parts(document)) {
		const names = path.slice(2);
		const name = names.at(-1)!;
		const matches = (pattern: RegExp) => names.some((part) => pattern.test(part));
		if (matches(cad.aprilTags)) {
			// Not baked, like driver stations below
			const { min, max } = getBounds(node);
			tags.push([0, 1, 2].map((axis) => (min[axis]! + max[axis]!) / 2));
		}
		if (driverStationPart.test(name)) {
			// Not baked, which a kept part is once below, and baking twice applies its placement twice
			const { min, max } = getBounds(node);
			stations.push([0, 1].map((axis) => (min[axis]! + max[axis]!) / 2));
		}
		if (matches(hardware) || matches(cad.hidden)) {
			sort(matches(cad.hidden) ? 'Hidden' : 'Hardware', names);
			node.dispose();
			continue;
		}
		const piece = isGamePiece(cad, names);
		if (piece) {
			sort('Staged game pieces', names);
			const mesh = node.getMesh()!;
			if (piece.color !== undefined) {
				const material = recolored(piece.color);
				for (const primitive of mesh.listPrimitives()) {
					primitive.setMaterial(material);
				}
			}
			if (piece.shape === 'sphere') {
				// One shared sphere where each is staged, see `instance()`
				const { min, max } = getBounds(node);
				sphere ??= sphereMesh(document, mesh.listPrimitives()[0]!.getMaterial()!);
				const size = max[0] - min[0];
				staged.addChild(
					document
						.createNode(name)
						.setMesh(sphere)
						.setTranslation([(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2])
						.setScale([size, size, size]),
				);
			} else {
				staged.addChild(
					document
						.createNode(name)
						.setMesh(mesh.setName(`${gamePieceMesh}: ${name}`))
						.setMatrix(node.getWorldMatrix()),
				);
			}
			node.dispose();
			continue;
		}
		const { min: partMin, max: partMax } = meshBounds(bake(document, node));
		const isCarpet = cad.carpet.test(name);
		const isClear = cad.clear !== undefined && matches(cad.clear);
		const isNetting = cad.netting !== undefined && matches(cad.netting);
		const color = cad.colors?.find(({ part }) => matches(part))?.color;
		const isAllianceTape = cad.allianceTape !== undefined && matches(cad.allianceTape);
		if (isAllianceTape) {
			const named = names
				.toReversed()
				.map((part) => allianceName.exec(part)?.[1]?.toLowerCase())
				.find((alliance) => alliance !== undefined);
			allianceTape.push({
				node,
				alliance: named === 'red' || named === 'blue' ? named : undefined,
				x: (partMin[0]! + partMax[0]!) / 2,
			});
		}
		if (!isCarpet && partMin[2]! > -flatHeight && partMax[2]! < flatHeight) {
			const lift = cad.seamTape?.test(name) === true ? seamLift : floorLift;
			transformMesh(node.getMesh()!, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, lift, 1]);
		}
		for (const primitive of node.getMesh()!.listPrimitives()) {
			const [red, green, blue] = primitive.getMaterial()!.getBaseColorFactor();
			const { min, max } = bounds(primitive);
			const x = (min[0]! + max[0]!) / 2;
			// The CAD's colors of alliance tape are wrong, it's colored once the CAD is placed
			if (!isAllianceTape && red > 0.3 && green < 0.05 && blue < 0.05) {
				redX += x;
			} else if (!isAllianceTape && blue > 0.3 && red < 0.05 && green < 0.1) {
				blueX += x;
			}
			if (isCarpet) {
				primitive.setMaterial(carpetMaterial);
			}
			if (color !== undefined) {
				primitive.setMaterial(recolored(color));
			}
			if (decal.test(name)) {
				primitive.setMaterial(decalMaterial(primitive.getMaterial()!));
			}
			if (isClear) {
				primitive.setMaterial(seeThroughMaterial(primitive.getMaterial()!, clearOpacity));
			} else if (isNetting) {
				primitive.setMaterial(seeThroughMaterial(primitive.getMaterial()!, nettingOpacity));
			}
		}
		if (isCarpet) {
			sort('Carpet', names);
			field.addChild(node);
		} else if (matches(cad.perimeter)) {
			sort('Field border', names);
			border.addChild(node);
		} else {
			sort('Field', names);
			field.addChild(node);
		}
	}
	for (const node of scene.listChildren()) {
		node.dispose();
	}
	// Red parts are toward +X in field coordinates, so the CAD is turned a half turn if they're toward -X in it
	const turned = redX < blueX;
	for (const { node, alliance, x } of allianceTape) {
		const material = recolored(
			(alliance ?? (x > 0 === turned ? 'blue' : 'red')) === 'red' ? allianceRed : allianceBlue,
		);
		for (const primitive of node.getMesh()!.listPrimitives()) {
			primitive.setMaterial(material);
		}
	}
	scene.addChild(
		document
			.createNode(`${season.year} field`)
			.setTranslation([season.length / 2, season.width / 2, 0])
			.setRotation(turned ? [0, 0, 1, 0] : [0, 0, 0, 1])
			.addChild(field)
			.addChild(border)
			.addChild(staged),
	);
	for (const [group, counts] of sorted) {
		const assemblies = [...counts]
			.toSorted(([, a], [, b]) => b - a)
			.map(([assembly, count]) => `${assembly} (${count})`);
		console.log(`${group}: ${assemblies.join(', ')}`);
	}
	console.log(turned ? 'Turned the CAD a half turn to put red toward +X' : 'Red is toward +X in the CAD');
	return { tags, stations, turned };
}

/** A CAD position in field coordinates, see `regroup()` */
function placed([x, y]: number[], turned: boolean): [number, number] {
	return turned ? [season.length / 2 - x!, season.width / 2 - y!] : [season.length / 2 + x!, season.width / 2 + y!];
}

function formatYs(ys: readonly number[]): string {
	return ys.map((y) => y.toFixed(3)).join(', ');
}

/** Whether measured positions aren't the wanted ones, both sorted */
function stationsOff(measured: readonly number[], wanted: readonly number[]): boolean {
	return (
		measured.length !== wanted.length ||
		wanted.some((y, index) => Math.abs(y - measured[index]!) > maxDriverStationError)
	);
}

/**
 * Checks the module's driver stations against the CAD's: blue's are listed 1 to 3, and red's are where `mirrored` puts
 * them. The CAD can't tell how red's are numbered, FIRST numbers them the way the field is symmetric.
 */
function checkDriverStations({ stations, turned }: Regrouped): void {
	const ys = (blue: boolean) =>
		stations
			.map((station) => placed(station, turned))
			.filter(([x]) => x < season.length / 2 === blue)
			.map(([, y]) => y)
			.toSorted((a, b) => b - a);
	const [blue, red] = [ys(true), ys(false)];
	console.log(`Driver stations are at Y ${formatYs(blue)} for blue and ${formatYs(red)} for red`);
	const expected = season.driverStations;
	const redExpected = expected.map((y) => (season.mirrored ? y : season.width - y)).toSorted((a, b) => b - a);
	if (expected.some((y, index) => index > 0 && y >= expected[index - 1]!)) {
		throw new Error("List the module's `driverStations` from 1 to 3, left to right as the blue drivers see them");
	}
	if (stationsOff(blue, expected)) {
		throw new Error(`The module's \`driverStations\` aren't the CAD's, set them to ${formatYs(blue)}`);
	}
	if (stationsOff(red, redExpected)) {
		throw new Error(`Red's driver stations aren't where \`mirrored: ${season.mirrored}\` puts them`);
	}
}

/** Checks the CAD's AprilTags are where WPILib's layout puts them, which they aren't if the model is placed wrong */
function checkTags({ tags, turned }: Regrouped, poses: readonly { x: number; y: number; z: number }[]): void {
	if (tags.length === 0) {
		throw new Error("Found none of the CAD's AprilTags, fix `aprilTags` in the season's module");
	}
	const placedTags = tags.map((tag) => [...placed(tag, turned), tag[2]!]);
	const errors = poses.map(({ x, y, z: height }) =>
		Math.min(...placedTags.map(([tagX, tagY, tagHeight]) => Math.hypot(tagX! - x, tagY! - y, tagHeight! - height))),
	);
	const mean = errors.reduce((sum, error) => sum + error, 0) / errors.length;
	console.log(
		`AprilTags are ${(mean * 100).toFixed(1)} cm from WPILib's on average, ${(Math.max(...errors) * 100).toFixed(1)} cm at most`,
	);
	if (mean > maxTagError) {
		throw new Error("The model doesn't line up with WPILib's AprilTag layout");
	}
}

async function buildModel(cad: Cad, step: string): Promise<void> {
	const document = await convert(step);
	const regrouped = regroup(document, cad);
	checkDriverStations(regrouped);
	if (layout) {
		checkTags(
			regrouped,
			layout.tags.map(({ pose }) => pose.translation),
		);
	}
	await document.transform(prune(), dedup(), weld());
	// As far as it can without moving more than `simplifyError`. `simplify()` limits each part's error to a share of its
	// size instead, which barely simplifies small detailed parts.
	for (const primitive of document
		.getRoot()
		.listMeshes()
		.flatMap((mesh) => mesh.listPrimitives())) {
		const { min, max } = bounds(primitive);
		const radius = Math.hypot(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!) / 2;
		simplifyPrimitive(primitive, {
			simplifier: MeshoptSimplifier,
			error: Math.min(simplifyError / radius, 1),
		});
	}
	// Copies of a game piece share a mesh, drawn once for all of them
	await document.transform(instance({ min: 2 }));
	// Instancing moves the copies to new nodes at the scene's root, in field coordinates, they go back under the node the
	// widget hides
	const scene = document.getRoot().listScenes()[0]!;
	const root = scene.listChildren().find((node) => node.getName() === `${season.year} field`)!;
	// Instancing removes it once all its game pieces have moved
	const staged =
		root.listChildren().find((node) => node.getName() === stagedGamePiecesNode) ??
		document.createNode(stagedGamePiecesNode);
	root.addChild(staged);
	for (const node of scene.listChildren()) {
		if (node.getExtension('EXT_mesh_gpu_instancing') && node.getMesh()?.getName().startsWith(gamePieceMesh) === true) {
			// Undoes the season's root node, a half turn or not around the field's center
			staged.addChild(
				node
					.setTranslation(
						regrouped.turned ? [season.length / 2, season.width / 2, 0] : [-season.length / 2, -season.width / 2, 0],
					)
					.setRotation(regrouped.turned ? [0, 0, 1, 0] : [0, 0, 0, 1]),
			);
		}
	}
	await document.transform(
		// Parts under the same node with the same color become one mesh, so the field takes a few draw calls
		join({ keepNamed: false }),
		prune(),
		quantize(),
		meshopt({ encoder: MeshoptEncoder, level: 'high' }),
	);
	// Added after pruning, which removes nodes without meshes
	if (layout) {
		const aprilTags = document.createNode('AprilTags');
		for (const { ID, pose } of layout.tags) {
			const { translation } = pose;
			const { W, X, Y, Z } = pose.rotation.quaternion;
			aprilTags.addChild(
				document
					.createNode(`AprilTag ${ID}`)
					.setTranslation([translation.x, translation.y, translation.z])
					.setRotation([X, Y, Z, W])
					.setExtras({ aprilTag: ID }),
			);
		}
		scene.addChild(aprilTags);
	}
	const glb = await io.writeBinary(document);
	const triangles = document
		.getRoot()
		.listMeshes()
		.flatMap((mesh) => mesh.listPrimitives())
		.reduce((sum, primitive) => sum + (primitive.getIndices()?.getCount() ?? 0) / 3, 0);
	const downloaded = gzipSync(glb, { level: 9 }).length;
	console.log(
		`Model: ${Math.round(triangles / 1000)}k triangles in ${document.getRoot().listMeshes().length} meshes, ${kilobytes(downloaded)} downloaded (${kilobytes(glb.length)} uncompressed)`,
	);
	if (downloaded > modelBudget) {
		throw new Error(`The model is over its ${kilobytes(modelBudget)} budget`);
	}
	const output = new URL(`field-${season.year}.glb`, seasons);
	await writeFile(output, glb);
	console.log(`Wrote ${fileURLToPath(output)}`);
}

const zoomSize = 48;
const zoom = 8;

/** Zoomed views of the middle of each of the field's edges in `image`, with its boundary drawn over them */
async function edgesPreview(image: Buffer, width: number, height: number, inset: { x: number; y: number }) {
	const edges = [
		{ x: inset.x, y: height / 2, vertical: true },
		{ x: width - inset.x, y: height / 2, vertical: true },
		{ x: width / 3, y: inset.y, vertical: false },
		{ x: width / 3, y: height - inset.y, vertical: false },
	];
	const tile = zoomSize * zoom;
	const tiles = await Promise.all(
		edges.map(async ({ x, y, vertical }) => {
			const left = Math.round(x - zoomSize / 2);
			const top = Math.round(y - zoomSize / 2);
			const line = vertical
				? `<line x1="${(x - left) * zoom}" y1="0" x2="${(x - left) * zoom}" y2="${tile}" stroke="#f0f" stroke-width="2"/>`
				: `<line x1="0" y1="${(y - top) * zoom}" x2="${tile}" y2="${(y - top) * zoom}" stroke="#f0f" stroke-width="2"/>`;
			const zoomed = await sharp(image)
				.extract({ left, top, width: zoomSize, height: zoomSize })
				.resize(tile, tile, { kernel: 'nearest' })
				.toBuffer();
			return sharp(zoomed)
				.composite([
					{
						input: Buffer.from(
							`<svg xmlns="http://www.w3.org/2000/svg" width="${tile}" height="${tile}">${line}</svg>`,
						),
					},
				])
				.png()
				.toBuffer();
		}),
	);
	return sharp({ create: { width: tile * 4 + 30, height: tile, channels: 4, background: '#000' } })
		.composite(tiles.map((input, index) => ({ input, left: index * (tile + 10), top: 0 })))
		.png()
		.toBuffer();
}

/** The image with its boundary and WPILib's AprilTags drawn over it, so they can be checked to line up */
function overviewPreview(image: Buffer, width: number, height: number, inset: { x: number; y: number }) {
	const pixelsPerMeter = { x: (width - inset.x * 2) / season.length, y: (height - inset.y * 2) / season.width };
	const tags = (layout?.tags ?? []).map(({ ID, pose: { translation } }) => {
		const x = inset.x + translation.x * pixelsPerMeter.x;
		// +Y is up in the image
		const y = inset.y + (season.width - translation.y) * pixelsPerMeter.y;
		return `<circle cx="${x}" cy="${y}" r="10" fill="none" stroke="#f0f" stroke-width="4"/><text x="${x + 14}" y="${y - 14}" fill="#f0f" font-size="40" font-family="sans-serif">${ID}</text>`;
	});
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="${inset.x}" y="${inset.y}" width="${width - inset.x * 2}" height="${height - inset.y * 2}" fill="none" stroke="#f0f" stroke-width="3"/>${tags.join('')}</svg>`;
	return sharp(image)
		.composite([{ input: Buffer.from(svg) }])
		.png()
		.toBuffer();
}

/**
 * Turns the render so blue is on the left, and resamples it to the field and its margin, so the field's boundary lands
 * at the same place in every season's image, see `FieldImage` in `@/widgets/field/image`
 */
async function buildImage({ boundary, redLeft }: NonNullable<Season['image']>, file: string): Promise<void> {
	const turned = await sharp(file)
		.ensureAlpha()
		.rotate(redLeft ? 180 : 0)
		.raw()
		.toBuffer({ resolveWithObject: true });
	const { width, height } = turned.info;
	const { left, top, right, bottom } = redLeft
		? {
				left: width - boundary.right,
				top: height - boundary.bottom,
				right: width - boundary.left,
				bottom: height - boundary.top,
			}
		: boundary;
	// The render's pixels per meter, which can differ a little across and along the field
	const scale = { x: (right - left) / season.length, y: (bottom - top) / season.width };
	const outputWidth = Math.round((season.length + fieldMargin * 2) * scale.x);
	const outputHeight = Math.round((season.width + fieldMargin * 2) * scale.x);
	// The output's top-left corner in the render, and how much it's stretched to fit whole pixels
	const corner = { x: left - fieldMargin * scale.x, y: top - fieldMargin * scale.y };
	const stretch = {
		x: outputWidth / ((season.length + fieldMargin * 2) * scale.x),
		y: outputHeight / ((season.width + fieldMargin * 2) * scale.y),
	};
	// Past the render's edges, the margin is filled with its color at the nearest corner
	const padding = Math.ceil(fieldMargin * Math.max(scale.x, scale.y)) + 2;
	const nearest =
		(Math.min(Math.max(Math.round(corner.y), 0), height - 1) * width +
			Math.min(Math.max(Math.round(corner.x), 0), width - 1)) *
		4;
	const [red, green, blue, alpha] = turned.data.subarray(nearest, nearest + 4);
	const background = { r: red!, g: green!, b: blue!, alpha: alpha! / 255 };
	const padded = await sharp(turned.data, { raw: turned.info })
		.extend({ top: padding, bottom: padding, left: padding, right: padding, background })
		.raw()
		.toBuffer({ resolveWithObject: true });
	// libvips maps pixel centers: output pixel = stretch * (input pixel + offset)
	const resampled = await sharp(padded.data, { raw: padded.info })
		.affine([stretch.x, 0, 0, stretch.y], {
			idx: 0.5 - 0.5 / stretch.x - (corner.x + padding),
			idy: 0.5 - 0.5 / stretch.y - (corner.y + padding),
			background,
			interpolator: sharp.interpolators.locallyBoundedBicubic,
		})
		.raw()
		.toBuffer({ resolveWithObject: true });
	const output = await sharp(resampled.data, { raw: resampled.info })
		.extract({ left: 0, top: 0, width: outputWidth, height: outputHeight })
		.png()
		.toBuffer();
	const webp = await sharp(output).webp({ quality: 85, effort: 6 }).toBuffer();
	console.log(`Image: ${outputWidth} × ${outputHeight}, ${kilobytes(webp.length)}`);
	if (webp.length > imageBudget) {
		throw new Error(`The image is over its ${kilobytes(imageBudget)} budget`);
	}
	const inset = {
		x: fieldMargin * (outputWidth / (season.length + fieldMargin * 2)),
		y: fieldMargin * (outputHeight / (season.width + fieldMargin * 2)),
	};
	const overview = joinPath(previews, 'image.png');
	const edges = joinPath(previews, 'edges.png');
	await writeFile(overview, await overviewPreview(output, outputWidth, outputHeight, inset));
	await writeFile(edges, await edgesPreview(output, outputWidth, outputHeight, inset));
	console.log(`Check the boundary and AprilTags in ${overview}, and the boundary on each edge in ${edges}`);
	const webpFile = new URL(`field-${season.year}.webp`, seasons);
	await writeFile(webpFile, webp);
	console.log(`Wrote ${fileURLToPath(webpFile)}`);
}

const layout = await aprilTagLayout();
if (values.step !== undefined) {
	if (season.cad === undefined) {
		throw new Error(`Add the CAD's part names to the ${year} module first`);
	}
	await buildModel(season.cad, values.step);
}
if (values.image !== undefined) {
	if (season.image === undefined) {
		throw new Error(`Add the image's boundary to the ${year} module first`);
	}
	await buildImage(season.image, values.image);
}
