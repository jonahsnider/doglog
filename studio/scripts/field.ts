// Builds a season's field for the field widget: its 3D model from FIRST's field CAD, and its 2D field and staged game
// pieces drawn from a finer model of the CAD, see `scripts/field-drawing.ts`, written beside its module in
// `src/widgets/field/seasons/`, which the app finds on its own.
//
//   pnpm field <year> [--step <path>]
//
// The finer model is kept in `scripts/.cache/`, so without `--step` it only redraws the 2D field from it, ex. after
// changing how it's drawn. Drawing takes several minutes and a few GB of memory. Kickoff checklist
// for a new season:
// 1. Copy last season's module to `<year>.ts`. Set the field's size and AprilTag layout from WPILib's layout JSON, or
//    leave the layout `undefined` until WPILib publishes it, which builds the model without tags. Add the year to the
//    field widget's Season option in `src/widgets/widget-info.ts` and make it the default. Set the driver stations and
//    whether the field is mirrored from the game manual, the next step checks them against the CAD.
// 2. Download FIRST's field STEP file (unzip it if it's zipped) and run with `--step`. It lists the CAD's assemblies
//    by what they became, fix the module's part names until the carpet, perimeter, game pieces, and hidden parts are
//    right. FIRST's CADs often color tape and game pieces wrong, see `allianceTape` and game pieces' `color`. It fails if the model's tags don't line up with WPILib's or it's over its size budget.
// 3. Look at both in Studio, then rerun with the layout once it's out.
//
// The model is written in WPILib 2026's field coordinates: meters, origin at the blue alliance wall's corner on the
// scoring table side, +X toward red, +Z up. Fasteners and other small hardware are removed, the rest is simplified and
// compressed, and the staged game pieces and the field's perimeter are each put under one node so the widget can hide
// them or make them see-through.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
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
import { IcosahedronGeometry } from 'three';
import * as z from 'zod';
import type { Season } from '../src/widgets/field/seasons/season.ts';
import { allianceShade, drawField, stagedGamePiecesNode } from './field-drawing.ts';

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: { step: { type: 'string' } },
});
const year = positionals[0];
if (year === undefined || !/^\d{4}$/u.test(year)) {
	throw new Error('Usage: pnpm field <year> [--step <path>]');
}
const season = z
	.object({ default: z.custom<Season>() })
	.parse(await import(`../src/widgets/field/seasons/${year}.ts`)).default;
const seasons = new URL('../src/widgets/field/seasons/', import.meta.url);
/** The finer model the 2D field is drawn from, too big to commit */
const drawingModel = new URL(`.cache/field-${season.year}.glb`, import.meta.url);

/** Each file's limit as downloaded, see the performance spec's light 3D field */
const modelBudget = 1024 * 1024;
const drawingBudget = 1024 * 1024;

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
/** Spherical game pieces are drawn as these spheres, so they can share one mesh, finer in the 2D field */
const sphereDetail = { model: 2, drawing: 24 };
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
				rotation: z.object({
					quaternion: z.object({ W: z.number(), X: z.number(), Y: z.number(), Z: z.number() }),
				}),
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
 * Converts the STEP file into the 3D model's and the drawing's GLBs with native OpenCascade, which takes seconds instead
 * of the WebAssembly build's minutes, and turns them so +Z is up and the field is along X
 */
async function convert(step: string): Promise<{ model: Document; drawing: Document }> {
	const directory = await mkdtemp(joinPath(tmpdir(), 'field-'));
	try {
		const [model, drawing] = ['model', 'drawing'].map((name) => joinPath(directory, `${name}.glb`));
		execFileSync(
			'uv',
			[
				'run',
				'--locked',
				'--project',
				fileURLToPath(new URL('field3d', import.meta.url)),
				fileURLToPath(new URL('field3d/step_to_glb.py', import.meta.url)),
				step,
				model!,
				drawing!,
			],
			{ stdio: 'inherit' },
		);
		const documents = { model: await io.read(model!), drawing: await io.read(drawing!) };
		for (const document of Object.values(documents)) {
			turnUpright(document, document === documents.model);
		}
		return documents;
	} finally {
		await rm(directory, { recursive: true });
	}
}

/** Turns a converted model so +Z is up and the field is along X */
function turnUpright(document: Document, log: boolean): void {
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
	if (log) {
		console.log(`The CAD's +${'XYZ'[up]} is up${ySize > xSize ? ', turned it to put the field along X' : ''}`);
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
function sphereMesh(document: Document, material: Material, detail: number): Mesh {
	const geometry = new IcosahedronGeometry(0.5, detail);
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
 * hidden parts, in field coordinates. The CAD is centered on the field, so the root node only moves it into place. Only
 * the 3D model's lists where its parts went.
 */
function regroup(document: Document, cad: Cad, kind: keyof typeof sphereDetail): Regrouped {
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
				sphere ??= sphereMesh(document, mesh.listPrimitives()[0]!.getMaterial()!, sphereDetail[kind]);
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
	// The CAD's and the tape's reds and blues become FIRST's, like the 2D field's
	for (const material of document.getRoot().listMaterials()) {
		const color = material.getBaseColorFactor();
		const shade = allianceShade(color);
		if (shade !== undefined) {
			material.setBaseColorFactor([...linearHex(shade), color[3]]);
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
	if (kind === 'drawing') {
		return { tags, stations, turned };
	}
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
	const { model: document, drawing } = await convert(step);
	regroup(drawing, cad, 'drawing');
	// Compressed from hundreds of MB, its positions to a quarter of a millimeter across the field
	await drawing.transform(prune(), weld(), meshopt({ encoder: MeshoptEncoder, quantizePosition: 16 }));
	await mkdir(new URL('.', drawingModel), { recursive: true });
	await writeFile(drawingModel, await io.writeBinary(drawing));
	const regrouped = regroup(document, cad, 'model');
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

/** Draws the 2D field and its staged game pieces from the season's finer model, see `drawField()` */
async function buildDrawing(): Promise<void> {
	if (!existsSync(drawingModel)) {
		throw new Error(`No model to draw ${season.year}'s field from yet, run with \`--step\` first`);
	}
	const drawings = drawField(await io.read(fileURLToPath(drawingModel)), season);
	const files = [
		[`field-${season.year}.svg`, drawings.field],
		[`field-${season.year}-game-pieces.svg`, drawings.gamePieces],
	] as const;
	const downloaded = files.reduce((sum, [, svg]) => sum + gzipSync(svg, { level: 9 }).length, 0);
	console.log(`Drawing: ${kilobytes(downloaded)} downloaded`);
	if (downloaded > drawingBudget) {
		throw new Error(`The drawing is over its ${kilobytes(drawingBudget)} budget`);
	}
	await Promise.all(
		files.map(async ([name, svg]) => {
			const output = new URL(name, seasons);
			await writeFile(output, svg);
			console.log(`Wrote ${fileURLToPath(output)}`);
		}),
	);
}

const layout = values.step === undefined ? undefined : await aprilTagLayout();
if (values.step !== undefined) {
	if (season.cad === undefined) {
		throw new Error(`Add the CAD's part names to the ${year} module first`);
	}
	await buildModel(season.cad, values.step);
}
await buildDrawing();
