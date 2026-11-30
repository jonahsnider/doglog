import { Extension, type Node, type ReaderContext, WebIO, type WriterContext } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

/** Keep CAD instance IDs attached to their nodes even when the writer assigns new indices. */
class CadMetadata extends Extension {
	static override readonly EXTENSION_NAME = 'PTC_onshape_metadata';
	override readonly extensionName = CadMetadata.EXTENSION_NAME;
	readonly #metadata = new Map<Node, unknown>();

	read({ jsonDoc, nodes }: ReaderContext): this {
		for (const [index, node] of nodes.entries()) {
			const metadata = jsonDoc.json.nodes?.[index]?.extensions?.[this.extensionName];
			if (metadata !== undefined) {
				this.#metadata.set(node, metadata);
			}
		}
		return this;
	}

	write({ jsonDoc, nodeIndexMap }: WriterContext): this {
		for (const [node, metadata] of this.#metadata) {
			const index = nodeIndexMap.get(node);
			const definition = index === undefined ? undefined : jsonDoc.json.nodes?.[index];
			if (definition === undefined) {
				throw new Error('Compression would remove a node with CAD metadata');
			}
			(definition.extensions ??= {})[this.extensionName] = metadata;
		}
		return this;
	}
}

export type CompressionStage = 'decode' | 'optimize' | 'encode';

/** Compress geometry without combining meshes, simplifying triangles, or rearranging the original nodes. */
export async function compressGlb(
	input: ArrayBuffer,
	onStage?: (stage: CompressionStage) => void,
): Promise<Uint8Array<ArrayBuffer>> {
	const extensions = [...ALL_EXTENSIONS, CadMetadata];
	const io = new WebIO().registerExtensions(extensions);
	const source = await io.binaryToJSON(new Uint8Array(input));
	const used = source.json.extensionsUsed ?? [];
	if (used.includes(EXTMeshoptCompression.EXTENSION_NAME)) {
		return new Uint8Array(input);
	}
	const unsupported = used.filter((name) => !extensions.some((extension) => extension.EXTENSION_NAME === name));
	if (unsupported.length > 0) {
		throw new Error(`Compression doesn't support these model extensions: ${unsupported.join(', ')}`);
	}
	onStage?.('decode');
	if (used.includes(KHRDracoMeshCompression.EXTENSION_NAME)) {
		const [{ default: createDecoder }, { default: wasmUrl }] = await Promise.all([
			import('draco3d/draco_decoder_nodejs.js'),
			import('draco3d/draco_decoder.wasm?url'),
		]);
		const wasm = await fetch(wasmUrl);
		if (!wasm.ok) {
			throw new Error('Could not load the Draco decoder');
		}
		io.registerDependencies({ 'draco3d.decoder': await createDecoder({ wasmBinary: await wasm.arrayBuffer() }) });
	}
	await MeshoptEncoder.ready;
	io.registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
	const document = await io.readJSON(source);
	const root = document.getRoot();
	root
		.listExtensionsUsed()
		.find((extension) => extension instanceof KHRDracoMeshCompression)
		?.dispose();
	// Studio uses the original exporter to decide whether the model's colors need linearizing.
	root.getAsset().generator = source.json.asset.generator;
	onStage?.('optimize');
	await document.transform(meshopt({ encoder: MeshoptEncoder }));
	onStage?.('encode');
	return io.writeBinary(document);
}
