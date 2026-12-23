import { indexRevlog, type RevlogValue } from 'revlog-parser';
import type { LogColumn, LogWriter } from '../../../packages/extension-sdk/src/parser';

type Signal = 'double' | 'float' | 'int64' | 'boolean' | 'string';

/** REV columns always have offsets and decode synchronously into worker-owned buffers. */
export interface RevColumn extends LogColumn<Signal> {
	readonly timestamps: Float64Array<ArrayBuffer>;
	readonly timestampUnit: 'us';
	readonly ends: Float64Array<ArrayBuffer>;
	read(): Float64Array<ArrayBuffer> | readonly RevlogValue[];
}

type Writer = Pick<LogWriter, 'setProgress'> & {
	registerColumn(column: RevColumn): void;
};

export function registerRevlogColumns(bytes: Uint8Array, log: Writer): number {
	const index = indexRevlog(bytes, (end) => log.setProgress(end / bytes.length));
	for (const column of index.columns) {
		const { name, type, unit, timestamps, ends } = column;
		if (type !== 'double' && type !== 'float' && type !== 'int64' && type !== 'boolean' && type !== 'string') {
			throw new Error(`Unsupported REV signal type "${type}" for ${name}.`);
		}
		log.registerColumn({
			name,
			type,
			...(unit !== undefined && unit !== '' ? { metadata: { unit } } : {}),
			timestamps,
			timestampUnit: 'us',
			ends,
			read() {
				const data = column.read();
				return 'numbers' in data ? data.numbers : data.values;
			},
		});
	}
	return index.bytesRead;
}
