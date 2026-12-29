import type { StorageFile } from '@/storage/client';
import type { LogSource } from '@/data/source';
import { type Run, type RunLog, groupRuns } from '@/sync/runs';

const nameOf = (path: string) => path.split('/').at(-1)!;

type OpenLog = Pick<LogSource, 'fileName' | 'run'>;

/** Reuse the exact source even when another folder contains a log with the same name. */
export function storedLogName(path: string, files: readonly StorageFile[], sources: readonly OpenLog[]) {
	const name = nameOf(path);
	const existing = sources.find(
		(source) => source.run?.logs.some((log) => log.name === source.fileName && log.stored === path) === true,
	);
	if (existing) {
		return existing.fileName;
	}
	if (
		sources.some((source) => source.fileName === name) ||
		files.some((file) => file.path !== path && nameOf(file.path) === name)
	) {
		return path.includes('/') ? path : `/${path}`;
	}
	return name;
}

/** Use the exact storage path for Cloud metadata. Infer missing run details from the original filename. */
export function fileRun(
	file: StorageFile,
	{
		files,
		runs,
		localRuns,
		sources,
	}: {
		files: readonly StorageFile[];
		/** The runs in Cloud, before they're merged with the ones on this computer by log name */
		runs: readonly Run[];
		localRuns: readonly Run[];
		sources: readonly OpenLog[];
	},
): { run: Run; log: RunLog } {
	const { path, size } = file;
	const name = nameOf(path);
	const sourceName = storedLogName(path, files, sources);
	const saved =
		sourceName === name && !sources.some((source) => source.fileName === name)
			? localRuns.flatMap((run) => run.logs).find((log) => log.name === name && log.size === size)?.path
			: undefined;
	const existing = runs.find((run) => run.logs.some((log) => log.stored === path));
	const known = existing?.logs.find((log) => log.stored === path);
	const log: RunLog = {
		name: sourceName,
		size,
		stored: path,
		...(known?.fileId !== undefined && { fileId: known.fileId }),
		...(saved !== undefined && { path: saved }),
	};
	if (existing) {
		return { run: { ...existing, logs: existing.logs.map((other) => (other === known ? log : other)) }, log };
	}
	const [named] = groupRuns([{ name, size }]);
	const folder = path.split('/').slice(0, -1).join('/');
	return {
		run: {
			...(named ?? { start: 0, match: undefined, kind: 'other', event: undefined, videos: [] }),
			folder,
			logs: [log],
		},
		log,
	};
}
