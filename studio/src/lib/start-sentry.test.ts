import { expect, test } from 'vite-plus/test';
import { filterMobileError } from './start-sentry';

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
