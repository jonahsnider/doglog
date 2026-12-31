import { test, expect } from 'vite-plus/test';
import type { Sources } from '@/data/source-store';
import { openSources, sourceTransitions } from './lifecycle';

test('visibility and load progress do not reopen sources, but a hidden live session still reconnects', () => {
	const events: string[] = [];
	let previous = openSources({ logs: [] });
	function update(sources: Sources) {
		const next = openSources(sources);
		sourceTransitions(previous, next, (event, source) => {
			events.push(`${event}/${source.id}`);
		});
		previous = next;
	}
	const log = { type: 'log', id: 'match', fileName: 'match.wpilog', status: 'loading' } as const;
	const live = { type: 'live', host: 'robot', status: 'connected' } as const;
	update({ logs: [log] });
	update({ logs: [{ ...log, status: 'loaded', hidden: true }], live });
	update({ logs: [log], live: { ...live, hidden: true, status: 'reconnecting' } });
	update({ logs: [log], live: { ...live, hidden: true } });
	update({ logs: [log], live: { ...live, host: 'simulator' } });
	update({ logs: [] });
	expect(events).toEqual([
		'sourceOpened/match',
		'sourceOpened/live',
		'liveConnected/live',
		'liveDisconnected/live',
		'liveConnected/live',
		'liveDisconnected/live',
		'sourceClosed/live',
		'sourceOpened/live',
		'liveConnected/live',
		'liveDisconnected/live',
		'sourceClosed/live',
		'sourceClosed/match',
	]);
});
