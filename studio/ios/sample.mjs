// The demo match ends with damaged records. Bundle its readable prefix as a sample, leaving the original alone.
import { readFile, writeFile } from 'node:fs/promises';
import xz from 'xz-decompress';
import { indexDataLog } from 'wpilog-parser';

const { XzReadableStream } = xz;
const file = await readFile('../web/public/demo/FRC_20250727_235138__E14.wpilogxz');
const bytes = await new Response(new XzReadableStream(new Blob([file]).stream())).bytes();
const { bytesRead, entries } = indexDataLog(bytes, { strict: true, invalidValues: 'raw' });
if (entries.length === 0) {
	throw new Error('No entries in the sample log');
}
await writeFile('ios/Renderer/Elimination 14.wpilog', bytes.subarray(0, bytesRead));
