import { ControlRecordType, type DataLogPreview, readRecords } from 'wpilog-parser';
import { logIndexer } from '@/data/parse-log';

/**
 * A split file can begin with data followed by a block of Start records. Only move that block if it defines
 * every preceding ID. The indexer owns the worker's buffer, so only the leading data needs a temporary copy.
 */
export function recoverLog({ bytes, error, entries }: DataLogPreview): DataLogPreview | undefined {
	if (error === undefined || entries.length > 0) {
		return undefined;
	}
	const records = readRecords(bytes);
	const pending = new Set<number>();
	let headerEnd = 0;
	let dataEnd = 0;
	let readingStarts = false;
	for (const record of records) {
		if (record.kind === 'header') {
			headerEnd = records.bytesRead;
		} else if (record.kind === 'data') {
			if (readingStarts) {
				return undefined;
			}
			pending.add(record.record.entryId);
			dataEnd = records.bytesRead;
		} else {
			if (record.payload.controlRecordType !== ControlRecordType.Start || !dataEnd) {
				return undefined;
			}
			readingStarts = true;
			pending.delete(record.payload.entryId);
			if (pending.size === 0) {
				const data = new Uint8Array(bytes.subarray(headerEnd, dataEnd));
				bytes.copyWithin(headerEnd, dataEnd, records.bytesRead);
				bytes.set(data, records.bytesRead - data.length);
				const indexer = logIndexer(() => false);
				indexer.scan(bytes);
				return indexer.end();
			}
		}
	}
	return undefined;
}
