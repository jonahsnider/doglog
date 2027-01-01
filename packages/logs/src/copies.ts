/** A robot may keep the same recording on multiple volumes. */
export function largestByName<T extends { name: string; size: number }>(files: readonly T[]): Map<string, T> {
	const copies = new Map<string, T>();
	for (const file of files) {
		if (file.size > (copies.get(file.name)?.size ?? -1)) copies.set(file.name, file);
	}
	return copies;
}
