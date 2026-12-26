import { expect, test } from 'vite-plus/test';
import { filterMobileError, filterStudioError } from './start-sentry';

test('mobile reports keep stack frames and opaque IDs without the thrown data or request history', () => {
	const url = 'https://example.com/private.wpilog';
	const stacktrace = { frames: [{ function: 'openLog', lineno: 42 }] };
	const event = filterMobileError({
		type: undefined,
		request: { url },
		transaction: url,
		message: url,
		extra: { __serialized__: { entries: [url] } },
		breadcrumbs: [{ message: url }],
		exception: {
			values: [
				{ type: 'Error', value: url, stacktrace },
				{ type: 'TypeError', value: url },
			],
		},
		user: { id: 'account' },
		tags: { 'cloud.team_id': 'team' },
	});
	expect(JSON.stringify(event)).not.toContain(url);
	expect(event).toMatchObject({
		exception: { values: [{ type: 'Error', stacktrace }, { type: 'TypeError' }] },
		user: { id: 'account' },
		tags: { 'cloud.team_id': 'team' },
	});
});

test('Cloud links stay out of desktop and web error reports after navigation', () => {
	const url = 'doglog://cloud?invite=private#secret=key';
	const event = filterStudioError({
		type: undefined,
		request: { url },
		transaction: url,
		extra: { __serialized__: { url } },
		breadcrumbs: [
			{ data: { arguments: [{ url }] } },
			{ data: { from: '/cloud#secret=key', to: '/logs' } },
			{ message: url },
			{ message: 'Loaded' },
		],
		message: 'Unexpected error',
	});
	expect(event).toEqual({ type: undefined, breadcrumbs: [{ message: 'Loaded' }], message: 'Unexpected error' });
	const error = filterStudioError({
		type: undefined,
		exception: { values: [{ type: 'Error', value: `Could not open ${url}` }] },
	});
	expect(JSON.stringify(error)).not.toContain(url);
});
