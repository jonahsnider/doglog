/** Logs that record NetworkTables put its topics under `/NT:`, live sessions show them without it */
export const ntLogPrefix = '/NT:';

/** `name` without the prefix of topics a log recorded from NetworkTables, ex. `/FMSInfo/EventName` for `/NT:/FMSInfo/EventName` */
export function withoutNtPrefix(name: string): string {
	return name.startsWith(`${ntLogPrefix}/`) ? name.slice(ntLogPrefix.length) : name;
}
