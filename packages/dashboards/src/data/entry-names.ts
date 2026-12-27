/** Logs that record NetworkTables put its topics under `/NT:`, live sessions show them without it */
export const ntLogPrefix = '/NT:';

/** `name` without the prefix of topics a log recorded from NetworkTables, ex. `/FMSInfo/EventName` for `/NT:/FMSInfo/EventName` */
export function withoutNtPrefix(name: string): string {
	return name.startsWith(`${ntLogPrefix}/`) ? name.slice(ntLogPrefix.length) : name;
}

/** Tables that publish a log's root entries over NetworkTables, in lookup order. */
export const liveLogTables = ['/AdvantageKit', '/PyKit'];
export const driverStationPrefixes = ['/DriverStation/', ...liveLogTables.map((table) => `${table}/DriverStation/`)];

export function recordedEntryName(name: string): string {
	const table = liveLogTables.find((prefix) => name.startsWith(`${prefix}/`));
	return table ? name.slice(table.length) : name;
}
