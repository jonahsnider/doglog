import type * as idb from 'idb-keyval';
import { strToU8, zipSync } from 'fflate';
import { expect, test, vi } from 'vite-plus/test';
import { createDataSet, flushData, setActiveData } from '@/data/data-store';
import { installExtension, removeExtension, setExtensionsDisabled } from './manager';
import { startProcessors } from './processors';

// oxlint-disable landmines/no-test-doubles -- No IndexedDB or browser animation frames in the Node test environment.
vi.mock('idb-keyval', async (importOriginal) => ({
	...(await importOriginal<typeof idb>()),
	set: () => Promise.resolve(),
	del: () => Promise.resolve(),
}));

test('aliases attach to an already open source, follow late entries and detach on disable or removal', async ({
	onTestFinished,
}) => {
	vi.stubGlobal('requestAnimationFrame', () => 0);
	// oxlint-enable landmines/no-test-doubles
	onTestFinished(() => {
		setExtensionsDisabled(false);
		setActiveData(undefined);
		vi.unstubAllGlobals();
	});
	startProcessors();
	const data = createDataSet();
	const speed = data.addEntry('/Drive/Speed', 'double');
	setActiveData(data);
	const manifest = {
		id: 'test.aliases',
		name: 'Aliases',
		version: '1.0.0',
		studioVersion: '2026.7.0',
		aliases: { '/Selected': ['/Drive'] },
	};
	await installExtension(zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)) }));
	flushData();
	expect(data.entries.get('/Selected/Speed')?.samples).toBe(speed.samples);
	setExtensionsDisabled(true);
	flushData();
	expect(data.entries.has('/Selected/Speed')).toBe(false);
	setExtensionsDisabled(false);
	const heading = data.addEntry('/Drive/Heading', 'double');
	flushData();
	expect(data.entries.get('/Selected/Heading')?.samples).toBe(heading.samples);
	// oxlint-disable-next-line landmines/no-cold-import-in-test -- Only team packages load the Cloud module.
	await removeExtension('local:test.aliases');
	flushData();
	expect(data.entries.has('/Selected/Heading')).toBe(false);
	expect(data.entries.get('/Drive/Speed')).toBe(speed);
});
