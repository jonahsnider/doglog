import { get } from 'idb-keyval';
import { createId } from '@doglog/dashboards/lib/random-id';

/** Folder inputs provide files but no lasting access to the directory. */
export type ProjectCopy = {
	readonly id: string;
	readonly revision?: string;
	readonly folder: string;
	// File until import, then null once its bytes are stored separately.
	readonly models: Map<string, File | null>;
	readonly files: Map<string, ArrayBuffer>;
};

const skippedFolders = new Set(['node_modules', 'build', 'bin', 'out', 'target', 'vendordeps']);

export function projectDirectory(name: string): boolean {
	return !name.startsWith('.') && !skippedFolders.has(name);
}

function newCopy(folder: string): ProjectCopy {
	return { id: createId(), folder, models: new Map(), files: new Map() };
}

async function addFile(copy: ProjectCopy, path: string, file: File): Promise<void> {
	if (path.toLowerCase().endsWith('.glb')) {
		copy.models.set(path, file);
	} else {
		// Only the presence of build.gradle matters when offering a starter config.
		copy.files.set(path, path === 'build.gradle' ? new ArrayBuffer(0) : await file.arrayBuffer());
	}
}

function keep(path: string): boolean {
	return (
		['doglog.jsonc', 'doglog.json', 'config.json', 'build.gradle'].includes(path) ||
		/^(?:[^/]+\/)?Robot_[^/]*\/config\.json$/u.test(path) ||
		path.toLowerCase().endsWith('.glb')
	);
}

export async function selectedProject(files: readonly File[]): Promise<ProjectCopy> {
	const folder = files[0]?.webkitRelativePath.split('/')[0];
	if (folder === undefined || folder === '') {
		throw new Error('Choose a folder with a robot project.');
	}
	const copy = newCopy(folder);
	await Promise.all(
		files.map(async (file) => {
			const path = file.webkitRelativePath.slice(folder.length + 1);
			if (
				keep(path) &&
				path
					.split('/')
					.slice(0, -1)
					.every((name) => projectDirectory(name))
			) {
				await addFile(copy, path, file);
			}
		}),
	);
	return copy;
}

export async function pickProjectCopy(): Promise<ProjectCopy | undefined> {
	const files = await new Promise<FileList | null>((resolve) => {
		const input = document.createElement('input');
		input.type = 'file';
		input.webkitdirectory = true;
		input.addEventListener('cancel', () => resolve(null));
		input.addEventListener('change', () => resolve(input.files));
		input.click();
	});
	return files && files.length > 0 ? selectedProject([...files]) : undefined;
}

function isDirectory(entry: FileSystemEntry): entry is FileSystemDirectoryEntry {
	return entry.isDirectory;
}

function regularFile(entry: FileSystemEntry): entry is FileSystemFileEntry {
	return entry.isFile;
}

/** Every entry in a folder, which a reader returns in batches until one is empty */
export function folderEntries(folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
	const reader = folder.createReader();
	const read = () =>
		new Promise<FileSystemEntry[]>((resolve, reject) => {
			reader.readEntries(resolve, reject);
		});
	const next = async (entries: FileSystemEntry[]): Promise<FileSystemEntry[]> => {
		const batch = await read();
		return batch.length === 0 ? entries : next([...entries, ...batch]);
	};
	return next([]);
}

export async function droppedProjectCopy(folder: FileSystemDirectoryEntry): Promise<ProjectCopy> {
	const copy = newCopy(folder.name);
	const visit = async (directory: FileSystemDirectoryEntry, prefix: string): Promise<void> => {
		await Promise.all(
			(await folderEntries(directory)).map(async (entry) => {
				const path = prefix + entry.name;
				if (isDirectory(entry) && projectDirectory(entry.name)) {
					await visit(entry, `${path}/`);
				} else if (regularFile(entry) && keep(path)) {
					const file = await new Promise<File>((resolve, reject) => {
						entry.file(resolve, reject);
					});
					await addFile(copy, path, file);
				}
			}),
		);
	};
	await visit(folder, '');
	return copy;
}

export function modelKey(copy: ProjectCopy, path: string): string {
	return `doglog-studio:robot-model:${copy.id}:${path}`;
}

export function readCopy(copy: ProjectCopy, file: string): Promise<ArrayBuffer | undefined> {
	const path = file.replaceAll('\\', '/');
	const model = copy.models.get(path);
	if (model === null) {
		return get<ArrayBuffer>(modelKey(copy, path));
	}
	return model?.arrayBuffer() ?? Promise.resolve(copy.files.get(path)?.slice(0));
}

/** Read models only once the config is valid. Store them separately so focusing Studio only loads configs. */
export async function separateModels(copy: ProjectCopy): Promise<[string, ArrayBuffer][]> {
	const models: [string, ArrayBuffer][] = [];
	await Promise.all(
		[...copy.models].map(async ([path, file]) => {
			if (file) {
				models.push([modelKey(copy, path), await file.arrayBuffer()]);
				copy.models.set(path, null);
			}
		}),
	);
	return models;
}
