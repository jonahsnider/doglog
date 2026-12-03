// Adds generated robot logs to the local storage `dev-local.ts` runs, in the layouts teams use, for testing the Logs
// page. Writes the bucket's folder directly, replacing the logs it adds and leaving anything else in the bucket.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { syntheticLog } from '../../studio/src/data/synthetic-log.ts';

const bucket = path.join(import.meta.dirname, '..', '.convex', 's3', 'logs');
const mb = 1024 * 1024;

// Paths relative to the bucket. Names are in UTC like WPILib's, folders in local time like Studio's uploads.
const logs: [string, number][] = [
	// Studio's layout for field matches and other runs, see the log-storage spec's folder layout
	['2027/CAPH/Q17/FRC_20270313_224012_CAPH_Q17.wpilog', 2 * mb],
	['2027/CAPH/Q18/FRC_20270313_231204_CAPH_Q18.wpilog', 3 * mb],
	['2027/CAPH/E2/FRC_20270314_201045_CAPH_E2.wpilog', 3 * mb],
	['2027/2027-03-09/17-15-00/FRC_20270310_011500.wpilog', 4 * mb],
	// Another tool's layouts: every log in one folder, and dated folders
	['logs/FRC_20261108_183000_CAFR_Q4.wpilog', 2 * mb],
	['logs/FRC_20261108_192210_CAFR_Q9.wpilog', 2 * mb],
	['2026/alpha-robot/2026-11-12/12-38-15/FRC_20261112_203815.wpilog', 1 * mb],
];

for (const [file, size] of logs) {
	const target = path.join(bucket, file);
	mkdirSync(path.dirname(target), { recursive: true });
	writeFileSync(target, syntheticLog(size));
	console.log(`Wrote ${file}`);
}
