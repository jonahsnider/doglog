// Extensions' fields and files in a frame, which Studio reads from their packages
import { createAtom } from '@tanstack/store';
import { type ExtensionFiles, mirroredFiles } from '@/extensions/files';
import { extensionSeason, extensionSeasons, type FieldSeason } from '@/widgets/field/seasons';
import type { ExtensionFileReply, RendererUpdate, ScopeRequest } from '../protocol';

/** The ID of the extension whose frame this is, `undefined` until Studio's first update */
export const ownExtension = createAtom<string | undefined>(undefined);

/** The Season option's value for an extension's `season` prop, which can leave out its own ID */
export function seasonId(season: string, owner: string, seasons: readonly FieldSeason[] = []): string {
	const own = `${owner}:${season}`;
	const isShared = season.includes(':') || /^\d{4}$/u.test(season);
	return isShared && !seasons.some(({ id }) => id === own) ? season : own;
}

export function mirrorExtensions(send: (request: ScopeRequest, transfer: Transferable[]) => void) {
	/** By extension and revision. Files of a package that stays the same aren't read again. */
	const opened = new Map<string, ExtensionFiles>();

	function read(extension: string, path: string): Promise<Uint8Array> {
		return new Promise((resolve, reject) => {
			const { port1, port2 } = new MessageChannel();
			const timeout = setTimeout(() => {
				port1.close();
				reject(new Error('Studio did not send the file.'));
			}, 30000);
			port1.addEventListener('message', ({ data }: MessageEvent<ExtensionFileReply>) => {
				clearTimeout(timeout);
				port1.close();
				if ('error' in data) {
					reject(new Error(data.error));
				} else {
					resolve(data.data);
				}
			});
			port1.start();
			send({ type: 'extensionFile', extension, path, reply: port2 }, [port2]);
		});
	}
	function filesOf(extension: string, revision: string): ExtensionFiles {
		const key = `${extension}:${revision}`;
		let files = opened.get(key);
		if (!files) {
			files = {
				revision: key,
				read: (path) => read(extension, path),
				// oxlint-disable-next-line no-console -- The SDK sends it to Studio's diagnostics
				report: (path, error) => console.error(`${path}: ${String(error)}`),
			};
			opened.set(key, files);
		}
		return files;
	}
	// A frame reloads with its own extension, so its files don't change
	mirroredFiles.set({ get: (extension) => filesOf(extension, '') });
	return {
		set({ owner, contributed }: NonNullable<RendererUpdate['extensions']>): void {
			ownExtension.set(owner);
			extensionSeasons.set(
				contributed.flatMap(({ extension, revision, fields }) =>
					fields.map((field) => extensionSeason(extension, field, filesOf(extension, revision))),
				),
			);
		},
		dispose(): void {
			mirroredFiles.set(undefined);
			ownExtension.set(undefined);
			extensionSeasons.set(undefined);
		},
	};
}
