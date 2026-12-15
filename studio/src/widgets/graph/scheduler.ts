import type { Source } from '@/data/source-store';
import { formatDuration, formatTime } from '@/timeline/format-time';
import { groupBy } from '@/lib/group-by';
import type { Samples } from '@/data/samples';

export type Run = {
	id: number;
	name: string;
	parent: number | undefined;
	parentRun?: Run;
	start: number;
	end: number;
	ended: boolean;
};

export function commandTiming(run: Run, origin: number, status: Source['status'] | undefined) {
	const start = formatTime(run.start, origin);
	const end = formatTime(run.end, origin);
	const elapsed = run.end - run.start;
	const duration = elapsed < 1_000_000 ? `${Math.round(elapsed / 1000)} ms` : formatDuration(elapsed);
	if (run.ended) {
		return { time: `${start} - ${end}`, duration };
	}
	// Count only observed time, even if another source keeps advancing.
	const until = status === 'connected' ? 'Now' : status === 'loaded' ? 'End of log' : `Last seen ${end}`;
	return { time: `${start} - ${until}`, duration };
}

type Lane = { key: number; requirement: string | undefined; runs: Run[] };

function mechanismNames(requirements: unknown): (string | undefined)[] {
	const names = new Set<string>();
	const mechanisms: readonly unknown[] = Array.isArray(requirements) ? requirements : [];
	for (const item of mechanisms) {
		if (
			typeof item === 'object' &&
			item !== null &&
			'name' in item &&
			typeof item.name === 'string' &&
			item.name !== ''
		) {
			names.add(item.name);
		}
	}
	return names.size > 0 ? [...names] : [undefined];
}

type Command = { id: number; name: string; parent_id?: unknown; requirements?: unknown };

function isCommand(value: unknown): value is Command {
	return (
		typeof value === 'object' &&
		value !== null &&
		'id' in value &&
		typeof value.id === 'number' &&
		'name' in value &&
		typeof value.name === 'string'
	);
}

class Scheduler {
	lanes: Lane[] = [];
	private laneCount = 0;
	private readonly groups = new Map<string | undefined, Lane[]>();

	private readonly active = new Map<number, Run>();
	private checked = 0;
	readonly rewrites: number;
	constructor(rewrites: number) {
		this.rewrites = rewrites;
	}

	private place(run: Run, requirement: string | undefined) {
		let group = this.groups.get(requirement);
		if (!group) {
			group = [];
			this.groups.set(requirement, group);
		}
		const free = group.find((lane) => lane.runs.at(-1)!.ended);
		if (free) {
			free.runs.push(run);
		} else {
			group.push({ key: this.laneCount++, requirement, runs: [run] });
		}
	}

	append(samples: Samples) {
		for (; this.checked < samples.length; this.checked++) {
			const snapshot = samples.value(this.checked);
			if (
				typeof snapshot !== 'object' ||
				!('running_commands' in snapshot) ||
				!Array.isArray(snapshot['running_commands'])
			) {
				continue;
			}
			const time = samples.timestamps[this.checked]!;
			const running = new Map<number, Command>();
			for (const command of snapshot['running_commands']) {
				if (isCommand(command)) {
					running.set(command.id, command);
				}
			}
			// A disappearance records a stop. The scheduler doesn't say whether the command was interrupted.
			for (const [id, run] of this.active) {
				run.end = time;
				if (!running.has(id)) {
					run.ended = true;
					this.active.delete(id);
				}
			}
			const children: Run[] = [];
			for (const [id, command] of running) {
				if (this.active.has(id)) {
					continue;
				}
				const run = {
					id,
					name: command.name,
					parent: typeof command.parent_id === 'number' ? command.parent_id : undefined,
					start: time,
					end: time,
					ended: false,
				};
				for (const requirement of mechanismNames(command.requirements)) {
					this.place(run, requirement);
				}
				this.active.set(run.id, run);
				if (run.parent !== undefined && run.parent !== id) {
					children.push(run);
				}
			}
			// Resolve parents after all starts in this snapshot, before a later run can reuse an ID.
			for (const child of children) {
				const parent = this.active.get(child.parent!);
				if (parent) {
					child.parentRun = parent;
				}
			}
		}

		// Keep overflow lanes beside their mechanism. Only a new lane changes the labels.
		if (this.lanes.length !== this.laneCount) {
			this.lanes = [...this.groups.values()].flat();
		}
	}
}

const schedulers = new WeakMap<Samples, Scheduler>();

/** Decode only new snapshots on live updates. A history edit invalidates the run boundaries. */
export function commandLanes(samples: Samples) {
	let scheduler = schedulers.get(samples);
	if (!scheduler || scheduler.rewrites !== samples.rewrites) {
		scheduler = new Scheduler(samples.rewrites);
		schedulers.set(samples, scheduler);
	}
	scheduler.append(samples);
	return scheduler.lanes;
}

/** First run that could overlap the view or pointer. */
export function firstRun(lane: readonly Run[], time: number) {
	let low = 0;
	let high = lane.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		const run = lane[mid]!;
		if (run.end < time || (run.ended && run.end === time)) {
			low = mid + 1;
		} else {
			high = mid;
		}
	}
	return low;
}

/** Keep the hovered run, its ancestors and descendants bright, excluding other branches. */
export function relatedRuns(hovered: Run, visible: Iterable<Run>) {
	const related = new Set<Run>();
	for (let run: Run | undefined = hovered; run && !related.has(run); run = run.parentRun) {
		related.add(run);
	}
	const children = groupBy(visible, (run) => run.parentRun);
	const pending = [hovered];
	while (pending.length > 0) {
		for (const child of children.get(pending.pop()) ?? []) {
			if (!related.has(child)) {
				related.add(child);
				pending.push(child);
			}
		}
	}
	return related;
}
