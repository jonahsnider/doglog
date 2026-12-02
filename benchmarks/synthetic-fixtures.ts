import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { syntheticLog } from '../studio/src/data/synthetic-log.ts';

const dir = join(import.meta.dirname, 'fixtures');
const sizesMb = [50, 100, 150];
const signal = '/Robot/SystemStats/BatteryVoltage';

/** Write match-shaped WPILOGs of about 50, 100, and 150 MB. The generator is deterministic, so reruns write the same files. */
export async function writeSyntheticFixtures() {
	await mkdir(dir, { recursive: true });
	const fixtures = [];
	for (const size of sizesMb) {
		const path = join(dir, `synthetic-${size}mb.wpilog`);
		await writeFile(path, syntheticLog(size * 1024 * 1024));
		fixtures.push({ path, signal, scopeSignal: signal });
	}
	return fixtures;
}

if (import.meta.main) {
	for (const { path } of await writeSyntheticFixtures()) console.log(path);
}
