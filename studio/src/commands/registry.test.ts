import { expect, test } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import type { ExtensionIntent } from '@/extensions/manifest';
import { matchesIntent, matchesName } from './registry';

test('name patterns match whole entry names, and each * stands for its own part', () => {
	expect(matchesName('/Arm/Angle', '/Arm/Angle')).toBe(true);
	expect(matchesName('/Arm', '/Arm/Angle')).toBe(false);
	expect(matchesName('/Drive/*/Velocity', '/Drive/Modules/0/Velocity')).toBe(true);
	expect(matchesName('/Drive/*/Velocity', '/Drive/Velocity')).toBe(false);
	expect(matchesName('*Pose*', '/Robot/PoseEstimate')).toBe(true);
	// The ends can't share characters, and neither can the middle with the end
	expect(matchesName('/A/*/A', '/A/A')).toBe(false);
	expect(matchesName('*ab*b', 'ab')).toBe(false);
	// Other pattern characters are literal
	expect(matchesName('/A.B[0]*', '/A.B[0]/C')).toBe(true);
	expect(matchesName('/A.B*', '/AxB')).toBe(false);
});

const declare = (rest: object): ExtensionIntent => ({ intent: 'visualize', resource: 'entry', ...rest });

test('entry declarations match a source type or decoded kind along with the name', () => {
	const entry = new DataSet(() => {}).addEntry('/Drive/Speed', 'double');
	const target = { type: 'entry' as const, entry };
	expect(matchesIntent(declare({}), 'visualize', target)).toBe(true);
	expect(matchesIntent(declare({ types: ['struct:Pose2d', 'double'] }), 'visualize', target)).toBe(true);
	expect(matchesIntent(declare({ types: ['number'], name: '/Drive/*' }), 'visualize', target)).toBe(true);
	expect(matchesIntent(declare({ types: ['number'], name: '/Arm/*' }), 'visualize', target)).toBe(false);
	expect(matchesIntent(declare({ types: ['string'] }), 'visualize', target)).toBe(false);
	expect(matchesIntent(declare({}), 'export', target)).toBe(false);
	expect(matchesIntent(declare({}), 'visualize', { type: 'source' })).toBe(false);
});
