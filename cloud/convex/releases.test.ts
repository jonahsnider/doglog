import { convexTest } from 'convex-test';
import { expect, test } from 'vite-plus/test';
import { api, internal } from './_generated/api';
import schema from './schema';

test('publishing updates a single release per channel for signed-out clients', async () => {
	const t = convexTest(schema, import.meta.glob('./**/*.ts'));
	const stable = { channel: 'stable' } as const;
	expect(await t.query(api.releases.latest, stable)).toBeNull();
	await t.mutation(internal.releases.publish, { ...stable, version: '1.0.0' });
	await t.mutation(internal.releases.publish, { channel: 'web', version: 'abc1234' });
	await t.mutation(internal.releases.publish, { ...stable, version: '1.1.0' });
	await t.mutation(internal.releases.publish, { ...stable, version: '1.1.0' });
	expect(await t.query(api.releases.latest, stable)).toBe('1.1.0');
	expect(await t.query(api.releases.latest, { channel: 'web' })).toBe('abc1234');
	expect(await t.query(api.releases.latest, { channel: 'nightly' })).toBeNull();
});
