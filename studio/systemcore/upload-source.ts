import { constants } from 'node:fs';
import { resolveFile, type Roots } from './logs';
import { open, type FileHandle } from 'node:fs/promises';
import type { RobotFile } from '@/systemcore/api';

export const partSize = 8 * 1024 * 1024;
export type Destination = { path: string; size: number; etag?: string };
export type Source = {
	file: RobotFile;
	handle: FileHandle;
	id: string;
	path: string;
	signal: AbortSignal;
	uploaded: () => void;
	verify: () => Promise<void>;
};

export async function readPart(source: Source, offset: number) {
	const buffer = Buffer.alloc(Math.min(partSize, source.file.size - offset));
	let total = 0;
	while (total < buffer.length) {
		source.signal.throwIfAborted();
		// oxlint-disable-next-line no-await-in-loop -- A short read determines the next offset.
		const { bytesRead } = await source.handle.read(buffer, total, buffer.length - total, offset + total);
		if (!bytesRead) {
			throw new Error('Log truncated');
		}
		total += bytesRead;
	}
	source.signal.throwIfAborted();
	return buffer;
}

export async function withLog(
	roots: Roots,
	file: RobotFile,
	signal: AbortSignal,
	put: (handle: FileHandle, verify: () => Promise<void>) => Promise<void>,
) {
	const resolve = () => resolveFile(roots, file.volume, file.name, file.revision);
	const handle = await open(resolve().path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		const verify = async () => {
			signal.throwIfAborted();
			resolve();
			const stat = await handle.stat();
			if (
				!stat.isFile() ||
				file.revision !== [stat.dev, stat.ino, stat.birthtimeMs, stat.ctimeMs, stat.size].join('-')
			) {
				throw new Error('Log changed');
			}
			signal.throwIfAborted();
		};
		await verify();
		await put(handle, verify);
	} finally {
		await handle.close();
	}
}
