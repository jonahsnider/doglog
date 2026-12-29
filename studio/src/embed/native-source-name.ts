/**
 * Disambiguate open sources while keeping the filename suffix for match and date parsing.
 * The result is a display name and must never be used as a device path.
 */
export function nativeSourceName(fileName: string, teamPath: string | null, open: ReadonlySet<string>): string {
	let name = fileName;
	if (open.has(name)) {
		name = teamPath === null ? `On this device/${fileName}` : `${teamPath.includes('/') ? '' : '/'}${teamPath}`;
	}
	for (let copy = 2; open.has(name); copy++) {
		name = `${copy}/${fileName}`;
	}
	return name;
}
