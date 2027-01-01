import { logFileExtension } from '@doglog/logs/names';
import { constants, lstatSync, readdirSync, statfsSync, renameSync, unlinkSync } from 'node:fs';
import { open } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';
import type { RobotFile } from '@/systemcore/api';

export type Roots = ReadonlyMap<string, string>;
function valid(name: string) {
	return !name.startsWith('.') && !/[/\\\p{Cc}]/u.test(name) && logFileExtension.test(name);
}
function describe(volume: string, dir: string, name: string): RobotFile | undefined {
	if (!valid(name)) {
		return undefined;
	}
	const stat = lstatSync(join(dir, name), { throwIfNoEntry: false });
	if (stat?.isFile() !== true) {
		return undefined;
	}
	return {
		volume,
		name,
		size: stat.size,
		modified: stat.mtimeMs,
		recent: Date.now() - stat.mtimeMs < 10000,
		revision: `${stat.dev}-${stat.ino}-${stat.birthtimeMs}-${stat.ctimeMs}-${stat.size}`,
	};
}
function signalLogs(volume: string, dir: string, name: string) {
	const folder = join(dir, name);
	try {
		return readdirSync(folder)
			.filter((child) => /\.hoot$/iu.test(child))
			.map((child) => describe(`${volume}/${name}`, folder, child))
			.filter((file) => file !== undefined);
	} catch {
		// A run directory may disappear or be unreadable while the robot creates it.
		return [];
	}
}

export function listLogs(roots: Roots) {
	const files: RobotFile[] = [];
	const volumes: { name: string; free: number }[] = [];
	const seen = new Set<string>();
	for (const [volume, dir] of roots) {
		const root = lstatSync(dir, { throwIfNoEntry: false });
		if (root?.isDirectory() !== true) {
			continue;
		}
		const key = `${root.dev}:${root.ino}`;
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		const stats = statfsSync(dir);
		volumes.push({ name: volume, free: stats.bavail * stats.bsize });
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const name = entry.name;
			if (entry.isDirectory() && !name.startsWith('.')) {
				files.push(...signalLogs(volume, dir, name));
				continue;
			}

			const file = describe(volume, dir, name);
			if (file) {
				files.push(file);
			}
		}
	}
	return { volumes, files };
}

export function resolveFile(roots: Roots, volume: string, name: string, revision: string, reading = false) {
	// Signal logs can be one run directory below a mount. Reject nested paths and symlink directories.
	const [mount, folder, ...extra] = volume.split('/');
	const root = roots.get(mount ?? '');
	if (
		root === undefined ||
		!lstatSync(root).isDirectory() ||
		extra.length > 0 ||
		(folder !== undefined && (folder.startsWith('.') || folder.includes('\\') || !/\.hoot$/iu.test(name)))
	) {
		throw new Error('Unknown storage');
	}
	const dir = folder === undefined ? root : join(root, folder);
	if (!lstatSync(dir).isDirectory()) {
		throw new Error('Unknown storage');
	}
	const file = describe(volume, dir, name);
	// A growing log may have advanced between listing and opening. Mutations always require an exact match.
	const [device, inode, birth, , size] = revision.split('-');
	const growing =
		reading &&
		file !== undefined &&
		file.revision.startsWith(`${device}-${inode}-${birth}-`) &&
		file.size > Number(size);
	if (!file || (!growing && file.revision !== revision)) {
		throw new Error('File changed');
	}
	return { dir, file, path: join(dir, name) };
}

export function changeLog(roots: Roots, volume: string, name: string, revision: string, next: string | null) {
	const { dir, path, file } = resolveFile(roots, volume, name, revision);
	if (file.recent) {
		throw new Error('Recently written');
	}
	if (next === null) {
		unlinkSync(path);
		return;
	}
	if (!valid(next) || logFileExtension.exec(next)?.[0] !== logFileExtension.exec(name)?.[0]) {
		throw new Error('Invalid name');
	}
	const destination = join(dir, next);
	if (lstatSync(destination, { throwIfNoEntry: false }) !== undefined) {
		throw new Error('Already exists');
	}
	renameSync(path, destination);
}

/** Read a fixed snapshot through one descriptor, including across enabled pauses. */
export async function transfer(
	roots: Roots,
	volume: string,
	name: string,
	revision: string,
	res: ServerResponse,
	paused: () => number,
) {
	const { path, file } = resolveFile(roots, volume, name, revision, true);
	const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		const stat = await handle.stat();
		if (
			!stat.isFile() ||
			!file.revision.startsWith(`${stat.dev}-${stat.ino}-${stat.birthtimeMs}-`) ||
			stat.size < file.size
		) {
			throw new Error('File changed');
		}
		res.writeHead(200, {
			'Content-Type': 'application/octet-stream',
			'Content-Length': file.size,
			'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
		});
		const controller = new AbortController();
		res.once('close', () => controller.abort());
		let offset = 0;
		// oxlint-disable no-await-in-loop -- Read only after the previous chunk drains and the robot is disabled.
		while (offset < file.size && !res.destroyed) {
			while (paused() > 0) {
				await wait(Math.min(500, paused()), undefined, { signal: controller.signal });
			}
			const buffer = Buffer.allocUnsafe(Math.min(65536, file.size - offset));
			const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
			if (!bytesRead) {
				throw new Error('File truncated');
			}
			if (paused() > 0) {
				continue;
			}
			if (!res.write(buffer.subarray(0, bytesRead))) {
				await once(res, 'drain', { signal: controller.signal });
			}
			offset += bytesRead;
		}
		// oxlint-enable no-await-in-loop
		res.end();
	} finally {
		await handle.close();
	}
}
