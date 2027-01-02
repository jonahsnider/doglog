// Reads files from extension packages for Studio's widgets, in Studio or in an extension's frame, which asks Studio
import { createAtom } from '@tanstack/store';
import { useSelector } from '@tanstack/react-store';
import { reportDiagnostic } from './diagnostics';
import { bundle } from './log-parsers';
import { type Extension, useExtensions } from './manager';

export type ExtensionFiles = {
	/** Changes when the package does, so files from the last one aren't shown */
	readonly revision: string;
	readonly read: (path: string) => Promise<Uint8Array>;
	readonly report: (path: string, error: unknown) => void;
};

/** Gets an extension's files by its ID in an extension's frame, `undefined` in Studio */
export const mirroredFiles = createAtom<{ readonly get: (extensionId: string) => ExtensionFiles } | undefined>(
	undefined,
);

let revisions = 0;
const opened = new WeakMap<Extension, ExtensionFiles>();

export function filesOf(extension: Extension): ExtensionFiles {
	let files = opened.get(extension);
	if (!files) {
		files = {
			revision: String(++revisions),
			async read(path) {
				const candidate = { extension, parser: { name: path, entrypoint: path } };
				const bytes: unknown = await bundle(candidate, AbortSignal.timeout(15000));
				// A path like `constructor` isn't a file
				if (!(bytes instanceof Uint8Array)) {
					throw new TypeError('File missing.');
				}
				return bytes;
			},
			report: (path, error) => reportDiagnostic(extension.key, '', 'error', `${path}: ${String(error)}`),
		};
		opened.set(extension, files);
	}
	return files;
}

export function useExtensionFiles(extensionId: string): ExtensionFiles | undefined {
	const mirrored = useSelector(mirroredFiles);
	const extension = useExtensions().find((item) => item.active && item.manifest.id === extensionId);
	return mirrored ? mirrored.get(extensionId) : extension && filesOf(extension);
}

/** Reads a GLB that only uses resources embedded in it. A relative URI would resolve against Studio's origin. */
export async function readModel(files: ExtensionFiles, path: string): Promise<Uint8Array> {
	const bytes = await files.read(path);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(16, true) !== 0x4e4f534a) {
		throw new Error('Expected a GLB model.');
	}
	JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))), (key, value: unknown) => {
		if (key === 'uri' && (typeof value !== 'string' || !value.startsWith('data:'))) {
			throw new Error('Embed all model assets in the GLB file.');
		}
		return value;
	});
	return bytes;
}
