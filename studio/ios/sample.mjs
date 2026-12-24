import { readFile, writeFile } from 'node:fs/promises';
import xz from 'xz-decompress';
import { indexDataLog } from 'wpilog-parser';

const { XzReadableStream } = xz;
const file = await readFile('../docs/public/demo/FRC_20251109_211045__E2.wpilogxz');
const bytes = await new Response(new XzReadableStream(new Blob([file]).stream())).bytes();
const { bytesRead, entries } = indexDataLog(bytes, { strict: true, invalidValues: 'raw' });
if (entries.length === 0 || bytesRead !== bytes.length) {
	throw new Error('Incomplete or empty sample log');
}
await writeFile(`${process.argv[2]}/Elimination 2.wpilog`, bytes);
