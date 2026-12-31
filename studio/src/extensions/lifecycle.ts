import type { Sources } from '@/data/source-store';
import type { Source, LifecycleEvents } from '../../../packages/extension-sdk/src/protocol';

export type EmitLifecycle = <K extends keyof LifecycleEvents>(event: K, payload: LifecycleEvents[K]) => void;

export function openSources({ live, logs }: Sources) {
	const sources: Source[] = logs.map(({ id, fileName }) => ({ id, name: fileName, type: 'log' }));
	if (live) {
		sources.unshift({ id: 'live', name: 'Live', type: 'live' });
	}
	return { sources, liveConnected: live?.status === 'connected', host: live?.host };
}

export function sourceTransitions(
	previous: ReturnType<typeof openSources>,
	next: ReturnType<typeof openSources>,
	emit: (event: 'sourceOpened' | 'sourceClosed' | 'liveConnected' | 'liveDisconnected', source: Source) => void,
) {
	const replaced = previous.host !== next.host;
	if (previous.liveConnected && (replaced || !next.liveConnected)) {
		emit('liveDisconnected', previous.sources[0]!);
	}
	const before = new Set(previous.sources.map((source) => source.id));
	const after = new Set(next.sources.map((source) => source.id));
	for (const source of previous.sources) {
		if (!after.has(source.id) || (source.type === 'live' && replaced)) {
			emit('sourceClosed', source);
		}
	}
	for (const source of next.sources) {
		if (!before.has(source.id) || (source.type === 'live' && replaced)) {
			emit('sourceOpened', source);
		}
	}
	if (next.liveConnected && (replaced || !previous.liveConnected)) {
		emit('liveConnected', next.sources[0]!);
	}
}
