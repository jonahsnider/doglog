// oxlint-disable unicorn/prefer-single-call -- Samples.push takes one timestamp and value at a time
import { expect, test } from 'vite-plus/test';
import { createSamples } from '@/data/samples';
import { commandLanes, commandTiming, firstRun, relatedRuns } from './scheduler';

test('command runs follow IDs across reordered snapshots and reuse lanes only after a stop', () => {
	const samples = createSamples('struct');
	const parent = { id: 0, name: 'Collect' };
	const child = { id: 1, name: 'Intake', parent_id: 0 };
	const next = { id: 2, name: 'Intake', parent_id: 0 };
	samples.push(10, { running_commands: [parent, child], queued_commands: [next] });
	samples.push(20, { running_commands: [child, parent] });
	expect(commandLanes(samples).map((lane) => lane.runs)).toMatchObject([
		[{ start: 10, end: 20, ended: false }],
		[{ id: 1, parent: 0 }],
	]);
	samples.push(30, { running_commands: [parent, next] });
	samples.push(40, { running_commands: [] });
	const lanes = commandLanes(samples).map((lane) => lane.runs);
	expect(lanes).toMatchObject([
		[{ id: 0, start: 10, end: 40, ended: true }],
		[
			{ id: 1, start: 10, end: 30, ended: true },
			{ id: 2, start: 30, end: 40, ended: true },
		],
	]);
	expect(firstRun(lanes[1]!, 30)).toBe(1);
	expect(firstRun(lanes[1]!, 40)).toBe(2);
});

test('late snapshots correct cached intervals and clearing history forgets active runs', () => {
	const samples = createSamples('struct');
	const active = { running_commands: [{ id: 1, name: 'Drive' }] };
	samples.push(10, active);
	samples.push(30, { running_commands: [] });
	expect(commandLanes(samples)[0]?.runs[0]?.end).toBe(30);
	samples.push(20, { running_commands: [] });
	expect(commandLanes(samples)[0]?.runs[0]?.end).toBe(20);
	samples.clear();
	samples.push(50, active);
	expect(commandLanes(samples).map((lane) => lane.runs)).toMatchObject([[{ start: 50, end: 50, ended: false }]]);
});

test('mechanisms retain their lanes when a command takes over both and unrelated commands overlap', () => {
	const samples = createSamples('struct');
	const drive = { name: 'Drive' };
	const arm = { name: 'Arm' };
	const auto = { id: 1, name: 'Auto', requirements: [] };
	const hold = { id: 2, name: 'Hold', requirements: [arm] };
	samples.push(1, { running_commands: [auto, hold, { id: 3, name: 'Drive', requirements: [drive] }] });
	samples.push(2, { running_commands: [auto, { id: 4, name: 'Align', requirements: [drive, arm, arm] }] });
	samples.push(3, { running_commands: [auto, hold, { id: 5, name: 'Raise', requirements: [arm] }] });
	const lanes = commandLanes(samples);
	expect(lanes.map(({ requirement, runs }) => [requirement, runs.map((run) => run.id)])).toEqual([
		[undefined, [1]],
		['Arm', [2, 4, 2]],
		['Arm', [5]],
		['Drive', [3, 4]],
	]);
	expect(lanes[1]?.runs[1]).toMatchObject({ start: 2, end: 3, ended: true });
	expect(lanes[3]?.runs[1]).toBe(lanes[1]?.runs[1]);
});

test('hover follows the selected branch in either direction even when children are logged first', () => {
	const samples = createSamples('struct');
	samples.push(1, {
		running_commands: [
			{ id: 3, name: 'Roll', parent_id: 2 },
			{ id: 2, name: 'Intake', parent_id: 1 },
			{ id: 1, name: 'Auto' },
			{ id: 4, name: 'Drive', parent_id: 1 },
		],
	});
	const runs = commandLanes(samples).map((lane) => lane.runs[0]!);
	const highlighted = (index: number) =>
		[...relatedRuns(runs[index]!, runs)].map((run) => run.id).toSorted((a, b) => a - b);
	expect(highlighted(1)).toEqual([1, 2, 3]);
	expect(highlighted(2)).toEqual([1, 2, 3, 4]);
	expect(highlighted(3)).toEqual([1, 4]);
});

test('an open run follows its source until a scheduler snapshot confirms the stop', () => {
	const samples = createSamples('struct');
	const active = { running_commands: [{ id: 1, name: 'Drive' }] };
	samples.push(2_000_000, active);
	samples.push(2_500_000, active);
	const run = commandLanes(samples)[0]!.runs[0]!;
	expect(commandTiming(run, 1_000_000, 'connected')).toEqual({ time: '0:01.00 - Now', duration: '500 ms' });
	expect(commandTiming(run, 1_000_000, 'loaded').time).toBe('0:01.00 - End of log');
	expect(commandTiming(run, 1_000_000, 'disconnected').time).toBe('0:01.00 - Last seen 0:01.50');
	samples.push(3_250_000, { running_commands: [] });
	commandLanes(samples);
	expect(commandTiming(run, 1_000_000, 'connected')).toEqual({ time: '0:01.00 - 0:02.25', duration: '1.25 s' });
});

test('a later command cannot become the parent of an existing run by reusing an ID', () => {
	const samples = createSamples('struct');
	const child = { id: 2, name: 'Intake', parent_id: 1 };
	samples.push(1, { running_commands: [child] });
	samples.push(2, { running_commands: [child, { id: 1, name: 'Drive' }] });
	const runs = commandLanes(samples).map((lane) => lane.runs[0]!);
	expect([...relatedRuns(runs[0]!, runs)]).toEqual([runs[0]]);
});

test('a late event batch resolves a snapshot stop and preserves commands between snapshots', () => {
	const samples = createSamples('struct');
	const events = createSamples('string[]');
	const wrist = { name: 'Wrist' };
	samples.push(1000, { running_commands: [{ id: 1, name: 'Move', requirements: [wrist] }] });
	samples.push(2000, { running_commands: [{ id: 2, name: 'Stow', requirements: [wrist] }] });
	expect(commandLanes(samples, events)[0]?.runs[0]?.outcome).toBeUndefined();

	events.push(
		1990,
		[
			['DogLog/Commands/1', '50000'],
			['interrupted', '1', '49900', 'Stow', '2'],
			['start', '2', '49901', 'Stow', '0', '1', 'Wrist'],
			['start', '3', '49902', 'Instant', '2', '0'],
			['completed', '3', '49905'],
		].flat(),
	);
	const [wristLane, other] = commandLanes(samples, events);
	expect(wristLane?.runs).toMatchObject([
		{ id: 1, end: 1890, outcome: 'Interrupted by Stow #2' },
		{ id: 2, start: 1891, end: 2000, ended: false },
	]);
	const instant = other!.runs[0]!;
	expect(instant).toMatchObject({ id: 3, start: 1892, end: 1895, outcome: 'Completed' });
	expect(instant.parentRun).toBe(wristLane?.runs[1]);
	expect(commandTiming(instant, 0, 'loaded').duration).toBe('<1 ms');

	events.push(2500, ['DogLog/Commands/1', '50510', 'canceled', '2', '50500']);
	expect(commandLanes(samples, events)[0]?.runs[1]).toMatchObject({ end: 2490, outcome: 'Canceled' });
	events.clear();
	expect(commandLanes(samples, events)).toHaveLength(1);
});

test('malformed or unrelated companion data cannot invent an outcome', () => {
	const samples = createSamples('struct');
	const events = createSamples('string[]');
	samples.push(1, { running_commands: [{ id: 9, name: 'Drive' }] });
	events.push(2, ['other', '2', 'completed', '9', '2']);
	events.push(3, ['DogLog/Commands/1', '3', 'canceled', '9', '3', 'start', '2', '3', 'missing fields']);
	expect(commandLanes(samples, events)[0]?.runs[0]?.ended).toBe(false);
	events.push(4, ['DogLog/Commands/1', '4', 'error', '9', '4']);
	expect(commandLanes(samples, events)[0]?.runs[0]).toMatchObject({ ended: true, outcome: 'Ended with error' });
});
