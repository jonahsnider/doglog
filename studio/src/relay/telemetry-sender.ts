import * as z from 'zod';
import type { NtTopic, NtValue, ReadonlyNtClient } from '@/nt/client';
import { isSchemaType } from '@/data/samples';
import { settingsStore } from '@/settings';
import { telemetryChannel, maxTopics, visible, topicName } from './telemetry-codec';

const interests = z.strictObject({
	topics: z.array(topicName).max(8192),
	prefixes: z.array(topicName.refine((name) => name !== '/')).max(512),
	reduce: z.boolean(),
});

type Sample = [id: number, time: number, value: NtValue];
type Change = Sample | ['+', number, NtTopic] | ['-', number] | ['p', number, Record<string, unknown>];

export function serveTelemetry(
	nt: ReadonlyNtClient,
	channel: RTCDataChannel,
	report?: (stats: { degraded: boolean }) => void,
): () => void {
	const topics = new Map<string, { id: number; type: string; fast: boolean; seen: boolean }>();
	let nextId = 0;
	let priority = new Set<string>();
	let prefixes: string[] = [];
	let reduce = false;
	let ping: number | undefined;
	let lastPing = performance.now();
	let unsubscribe: (() => void) | undefined;
	let warned = false;
	let congestedAt: number | undefined;
	let lastBackground = performance.now();
	const background = new Map<number, Sample>();
	const latest = new Map<number, Sample>();
	let changes: Change[] = [];
	let lastRequest = -Infinity;
	let pending: unknown;
	const fast = (name: string, type: string) =>
		isSchemaType(type) || priority.has(name) || prefixes.some((prefix) => name.startsWith(prefix));

	function receive(message: unknown) {
		if (typeof message === 'number' && Number.isFinite(message)) {
			unsubscribe ??= subscribe();
			ping = message;
			lastPing = performance.now();
			return;
		}
		pending = message;
		if (performance.now() - lastRequest >= 100) {
			applyPriority();
		}
	}
	function applyPriority() {
		const request = interests.parse(pending);
		pending = undefined;
		lastRequest = performance.now();
		reduce = request.reduce;
		priority = new Set(request.topics);
		prefixes = request.prefixes;
		// The direct live source already requests every update when allowed.
		// A viewer can raise individual priorities, never enable full rate.
		nt.setLivePriority({ topics: request.topics, prefixes });
		for (const [name, topic] of topics) {
			topic.fast = fast(name, topic.type);
			const sample = background.get(topic.id);
			if (sample && topic.fast) {
				latest.set(topic.id, sample);
				background.delete(topic.id);
			}
		}
	}

	function flush() {
		const now = performance.now();
		if (now - lastPing > 10000) {
			wire.fail();
			return;
		}
		if (!unsubscribe) {
			return;
		}
		if (pending !== undefined && now - lastRequest >= 100) {
			applyPriority();
		}
		const congested = wire.blocked() || congestedAt !== undefined;
		if (warned !== congested) {
			warned = congested;
			report?.({ degraded: congested });
		}
		if (wire.blocked()) {
			congestedAt ??= now;
			if (now - congestedAt > 10000) {
				wire.fail();
			}
			return;
		}
		if (now - lastBackground >= 2000 || !(reduce || settingsStore.get().reduceLiveBandwidth)) {
			for (const value of background.values()) {
				latest.set(value[0], value);
			}
			background.clear();
			lastBackground = now;
		}
		if (changes.length === 0 && latest.size === 0 && ping === undefined) {
			return;
		}
		const clock = nt.serverTime();
		if (clock === undefined) {
			wire.fail();
			return;
		}
		for (const sample of latest.values()) {
			changes.push(sample);
		}
		latest.clear();
		// Exclude the time spent waiting for the next batch from the round trip.
		const echo = ping === undefined ? null : ping + (now - lastPing);
		wire.send([clock, echo, congestedAt !== undefined, changes]);
		changes = [];
		ping = undefined;
		congestedAt = undefined;
	}

	function forget(name: string) {
		const topic = topics.get(name);
		if (!topic) {
			return;
		}
		changes.push(['-', topic.id]);
		topics.delete(name);
		latest.delete(topic.id);
		background.delete(topic.id);
	}

	const wire = telemetryChannel(channel, receive, flush, () => unsubscribe?.(), true);
	function subscribe() {
		return nt.subscribe(
			'/',
			{ periodic: 2 },
			{
				announce(topic) {
					if (!visible(topic.name)) {
						return;
					}
					if (topics.size >= maxTopics || changes.length >= maxTopics * 2) {
						wire.fail();
						return;
					}
					forget(topic.name);
					const id = nextId++;
					topics.set(topic.name, { id, type: topic.type, fast: fast(topic.name, topic.type), seen: false });
					changes.push(['+', id, topic]);
				},
				unannounce: forget,
				properties(name, update) {
					const topic = topics.get(name);
					if (!topic) {
						return;
					}
					if (changes.length >= maxTopics * 2) {
						wire.fail();
						return;
					}
					changes.push(['p', topic.id, update]);
				},
				value(name, _type, value, time) {
					const topic = topics.get(name);
					if (!topic) {
						return;
					}
					const sample: Sample = [topic.id, time, value];
					if (topic.seen && !topic.fast && (reduce || settingsStore.get().reduceLiveBandwidth)) {
						background.set(topic.id, sample);
					} else if (wire.blocked() || latest.has(topic.id) || changes.length >= maxTopics * 2) {
						background.delete(topic.id);
						congestedAt ??= performance.now();
						latest.set(topic.id, sample);
					} else {
						background.delete(topic.id);
						changes.push(sample);
					}
					topic.seen = true;
				},
			},
		);
	}
	return wire.stop;
}
