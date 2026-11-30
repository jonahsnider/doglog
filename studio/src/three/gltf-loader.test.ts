import { Document, Extension, NodeIO, type WriterContext } from '@gltf-transform/core';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';
import { Box3 } from 'three';
import { expect, test } from 'vite-plus/test';
import { compressGlb } from '@/three/compress-glb';
import { gltfLoader } from '@/three/gltf-loader';
import { findNode, keepNodeNames, modelNodes } from '@/three/model-nodes';

test('loads geometry from a GLB that requires Meshopt', async () => {
	await MeshoptEncoder.ready;
	const document = new Document();
	document.createExtension(EXTMeshoptCompression).setRequired(true);
	const positions = document
		.createAccessor()
		.setBuffer(document.createBuffer())
		.setType('VEC3')
		.setArray(new Float32Array([-1, 0, 0, 2, 0, 0, 0, 3, 0]));
	const mesh = document.createMesh().addPrimitive(document.createPrimitive().setAttribute('POSITION', positions));
	document.createScene().addChild(document.createNode().setMesh(mesh));
	const io = new NodeIO()
		.registerExtensions([EXTMeshoptCompression])
		.registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

	const glb = await io.writeBinary(document);
	const { scene } = await gltfLoader.parseAsync(Uint8Array.from(glb).buffer, '');
	const bounds = new Box3().setFromObject(scene, true);
	expect(bounds.min.toArray()).toEqual([-1, 0, 0]);
	expect(bounds.max.toArray()).toEqual([2, 3, 0]);
});

test('compresses CAD geometry without losing part bindings or the exporter', async () => {
	class CadFixture extends Extension {
		static override readonly EXTENSION_NAME = 'PTC_onshape_metadata';
		override readonly extensionName = CadFixture.EXTENSION_NAME;
		read(): this {
			return this;
		}
		write({ jsonDoc }: WriterContext): this {
			const [, moving, fixed] = jsonDoc.json.nodes!;
			moving!.extensions = { PTC_onshape_metadata: { id: ['moving'] } };
			fixed!.extensions = { PTC_onshape_metadata: { id: ['fixed'] } };
			return this;
		}
	}
	const document = new Document();
	document.createExtension(CadFixture);
	document.getRoot().getAsset().generator = 'ONSHAPE';
	const buffer = document.createBuffer();
	const positions = document
		.createAccessor()
		.setBuffer(buffer)
		.setType('VEC3')
		.setArray(new Float32Array([-1, 0, 0, 2, 0, 0, 0, 3, 0]));
	const indices = document
		.createAccessor()
		.setBuffer(buffer)
		.setType('SCALAR')
		.setArray(new Uint16Array([0, 1, 2]));
	const mesh = document
		.createMesh()
		.addPrimitive(document.createPrimitive().setAttribute('POSITION', positions).setIndices(indices));
	const assembly = document.createNode('Assembly');
	assembly.addChild(document.createNode('Part <1>').setTranslation([0, 0, 7]).setMesh(mesh));
	assembly.addChild(document.createNode('Part <1>').setTranslation([0, 0, 11]).setMesh(mesh));
	document.createScene().addChild(assembly);
	const glb = await new NodeIO().registerExtensions([CadFixture]).writeBinary(document);
	const stages: string[] = [];
	const compressed = await compressGlb(glb.buffer, (stage) => {
		stages.push(stage);
	});
	expect(stages).toEqual(['decode', 'optimize', 'encode']);
	const { json } = await new NodeIO().binaryToJSON(compressed);
	expect(json.extensionsRequired).toContain('EXT_meshopt_compression');
	const gltf = await gltfLoader.parseAsync(compressed.buffer, '');
	expect(gltf.asset.generator).toBe('ONSHAPE');
	keepNodeNames(gltf);
	const nodes = modelNodes(gltf.scene);
	const moving = findNode(nodes, [{ name: 'Assembly' }, { name: 'Part <1>', id: ['moving'] }])!;
	expect(moving.path).toEqual(['Assembly', 'Part <1>']);
	const bounds = new Box3().setFromObject(moving.object, true);
	expect(bounds.min.x).toBeCloseTo(-1, 3);
	expect(bounds.max.y).toBeCloseTo(3, 3);
	expect(bounds.min.z).toBeCloseTo(7, 3);
});
