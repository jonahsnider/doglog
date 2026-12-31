import { beforeEach, expect, test, vi } from 'vite-plus/test';
import { createSamples } from '@/data/samples';
import { sourceState } from '@/data/source-store';
import { historyUpdate } from '../host-data';
import type { MirroredSource, ScopeRequest } from '../protocol';
import { createMirror } from './mirror';

const speed = { name: '/speed', type: 'double', metadata: {} };
const source: MirroredSource = {
	id: 'log-1',
	type: 'log',
	name: 'match.wpilog',
	status: 'loaded',
	waitingForData: false,
	entries: [speed, { name: '/voltage', type: 'double', metadata: {} }],
	schemas: new Map(),
};

beforeEach(() => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Node has no frames
	vi.stubGlobal('requestAnimationFrame', queueMicrotask);
});

function setUp() {
	const requests: ScopeRequest[] = [];
	const mirror = createMirror((request) => {
		requests.push(request);
	});
	mirror.setSources([source]);
	return { mirror, requests };
}

function read(): unknown[] {
	const { samples } = sourceState.logData.get('log-1')!.entries.get('/speed')!;
	return Array.from({ length: samples.length }, (_, index) => samples.value(index));
}

test('only asks for the entries that are read, and once', () => {
	const { requests } = setUp();
	expect(requests).toEqual([]);
	read();
	read();
	expect(requests).toEqual([{ type: 'watch', source: 'log-1', name: '/speed', active: true }]);
});

test('follows a history as it grows, is rewritten, and is cleared', () => {
	const { mirror } = setUp();
	const samples = createSamples('number');
	let sent: Parameters<typeof historyUpdate>[3];
	const send = () => {
		const { update } = historyUpdate('log-1', '/speed', samples, sent)!;
		sent = { samples, rewrites: samples.rewrites, length: samples.length };
		mirror.setHistories([update]);
		return update;
	};
	samples.push(1, 10);
	send();
	expect(read()).toEqual([10]);
	samples.push(3, 30);
	// Only what's new
	expect(send()).toMatchObject({ timestamps: [3], values: [30] });
	expect(read()).toEqual([10, 30]);
	samples.push(2, 20);
	send();
	expect(read()).toEqual([10, 20, 30]);
	expect(historyUpdate('log-1', '/speed', samples, sent)).toBeUndefined();
	samples.clear();
	send();
	expect(read()).toEqual([]);
	samples.push(4, 40);
	send();
	expect(read()).toEqual([40]);
});

test('stops watching an entry its source no longer has', () => {
	const { mirror, requests } = setUp();
	read();
	mirror.setSources([{ ...source, entries: source.entries.slice(1) }]);
	expect(requests.at(-1)).toEqual({ type: 'watch', source: 'log-1', name: '/speed', active: false });
});
