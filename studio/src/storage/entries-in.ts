import type { StorageFile } from '@/storage/client';
import { isStudioFile } from '@/storage/format';

export interface Entry {
	name: string;
	/** Relative to the root folder */
	path: string;
	folder: boolean;
	/** Files in it, for folders */
	files: StorageFile[];
	size: number;
}

const fileOrder = new Intl.Collator(undefined, { numeric: true });

/** What's directly in `folder` */
export function entriesIn(files: readonly StorageFile[], folder: string, created: readonly string[]): Entry[] {
	const prefix = folder === '' ? '' : `${folder}/`;
	const entries = new Map<string, Entry>();
	const add = (name: string, isFolder: boolean, file?: StorageFile) => {
		const path = prefix + name;
		const entry = entries.get(path) ?? { name, path, folder: isFolder, files: [], size: 0 };
		if (file) {
			entry.files.push(file);
			entry.size += file.size;
		}
		entries.set(path, entry);
	};
	for (const file of files) {
		if (file.path.startsWith(prefix) && !isStudioFile(file.path)) {
			const [name, ...rest] = file.path.slice(prefix.length).split('/');
			add(name!, rest.length > 0, file);
		}
	}
	// Folders exist once something is in them, new ones are kept here until then
	for (const path of created) {
		if (path.startsWith(prefix) && !path.slice(prefix.length).includes('/')) {
			add(path.slice(prefix.length), true);
		}
	}
	return [...entries.values()].toSorted(
		(a, b) => Number(b.folder) - Number(a.folder) || fileOrder.compare(b.name, a.name),
	);
}

/** Files in `folder` or any folder in it whose path from `folder` contains `query`, in descending order by path */
export function searchFiles(files: readonly StorageFile[], folder: string, query: string): Entry[] {
	const prefix = folder === '' ? '' : `${folder}/`;
	const text = query.toLowerCase();
	return files
		.filter(
			({ path }) =>
				path.startsWith(prefix) && !isStudioFile(path) && path.slice(prefix.length).toLowerCase().includes(text),
		)
		.map((file) => ({
			name: file.path.split('/').at(-1)!,
			path: file.path,
			folder: false,
			files: [file],
			size: file.size,
		}))
		.toSorted((a, b) => fileOrder.compare(b.path, a.path));
}
