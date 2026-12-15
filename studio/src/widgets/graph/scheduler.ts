import { commandEvents } from './command-events';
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
	outcome?: string;
};

export function commandTiming(run: Run, origin: number, status: Source['status'] | undefined) {
	const start = formatTime(run.start, origin);
	const end = formatTime(run.end, origin);
	const elapsed = run.end - run.start;
	const duration =
		elapsed > 0 && elapsed < 1000
			? '<1 ms'
			: elapsed < 1_000_000
				? `${Math.round(elapsed / 1000)} ms`
				: formatDuration(elapsed);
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
	private batches = 0;
	private lastTime = -Infinity;
	readonly eventRewrites: number | undefined;
	readonly events: Samples | undefined;
	readonly rewrites: number;
	constructor(rewrites: number, events: Samples | undefined) {
		this.events = events;
		this.eventRewrites = events?.rewrites;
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

	private start(run: Run, requirements: (string | undefined)[]) {
		this.active.set(run.id, run);
		for (const requirement of requirements) {
			this.place(run, requirement);
		}
	}

	private applyEvents(value: unknown, timestamp: number) {
		for (const event of commandEvents(value, timestamp)) {
			const active = this.active.get(event.id);
			if ('outcome' in event) {
				if (active) {
					active.end = Math.max(active.start, event.time);
					active.ended = true;
					active.outcome = event.outcome;
					this.active.delete(event.id);
				}
			} else if (!active) {
				const { id, name, parent, time, requirements } = event;
				const run: Run = { id, name, parent, start: time, end: time, ended: false };
				const owner = parent === undefined ? undefined : this.active.get(parent);
				if (owner) {
					run.parentRun = owner;
				}
				this.start(run, requirements.length > 0 ? [...new Set(requirements)] : [undefined]);
			}
		}
	}

	private snapshot(snapshot: unknown, time: number) {
		if (
			snapshot === null ||
			typeof snapshot !== 'object' ||
			!('running_commands' in snapshot) ||
			!Array.isArray(snapshot.running_commands)
		) {
			return;
		}
		const running = new Map<number, Command>();
		for (const command of snapshot.running_commands) {
			if (isCommand(command)) {
				running.set(command.id, command);
			}
		}
		// A disappearance alone gives no reason for the stop.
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
			this.start(run, mechanismNames(command.requirements));
			if (run.parent !== undefined && run.parent !== id) {
				children.push(run);
			}
		}
		// Parents can follow children in a snapshot.
		for (const child of children) {
			const parent = this.active.get(child.parent!);
			if (parent) {
				child.parentRun = parent;
			}
		}
	}

	// Live topics may arrive in either order, even when each stream is individually sorted.
	isLate(samples: Samples, events: Samples | undefined) {
		return (
			(this.checked < samples.length && samples.timestamps[this.checked]! < this.lastTime) ||
			(events !== undefined && this.batches < events.length && events.timestamps[this.batches]! <= this.lastTime)
		);
	}

	append(samples: Samples) {
		const events = this.events;
		while (this.checked < samples.length || this.batches < (events?.length ?? 0)) {
			const next = this.checked < samples.length ? samples.timestamps[this.checked]! : Infinity;
			if (events && this.batches < events.length && events.timestamps[this.batches]! <= next) {
				this.lastTime = events.timestamps[this.batches]!;
				this.applyEvents(events.value(this.batches++), this.lastTime);
			} else {
				this.lastTime = next;
				this.snapshot(samples.value(this.checked++), next);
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
export function commandLanes(samples: Samples, events?: Samples) {
	let scheduler = schedulers.get(samples);
	if (
		!scheduler ||
		scheduler.rewrites !== samples.rewrites ||
		scheduler.events !== events ||
		scheduler.eventRewrites !== events?.rewrites ||
		scheduler.isLate(samples, events)
	) {
		scheduler = new Scheduler(samples.rewrites, events);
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
