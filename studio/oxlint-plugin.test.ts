import { RuleTester } from 'vite-plus/lint/plugins-dev';
import { expect, it } from 'vite-plus/test';
import plugin from './oxlint-plugin';

it('requires theme colors in StyleX', () => {
	expect(() =>
		new RuleTester().run('no-hardcoded-color', plugin.rules['no-hardcoded-color'], {
			valid: [
				"stylex.create({ name: { color: colorVars['--color-text-secondary'] } })",
				"stylex.create({ icon: { fill: 'currentColor', backgroundColor: 'transparent' } })",
				"stylex.create({ row: { backgroundColor: 'color-mix(in srgb, var(--color-accent) 10%, transparent)' } })",
			],
			invalid: [
				{ code: "stylex.create({ name: { color: '#777' } })", errors: 1 },
				{ code: "stylex.defineConsts({ scrim: '#000' })", errors: 1 },
				{ code: "stylex.defineConsts({ cardShadow: '0 1px 2px rgba(0,0,0,0.5)' })", errors: 1 },
				{ code: "stylex.create({ row: { border: '1px solid red' } })", errors: 1 },
				{ code: "stylex.create({ name: { color: { ':hover': 'gray' } } })", errors: 1 },
				{ code: "stylex.create({ row: { boxShadow: '0 1px 2px rgb(0 0 0 / 50%)' } })", errors: 1 },
			],
		}),
	).not.toThrow();
});

it('rejects fractional opacity in styles and keyframes', () => {
	expect(() =>
		new RuleTester().run('no-fractional-opacity', plugin.rules['no-fractional-opacity'], {
			valid: [
				"stylex.create({ controls: { opacity: { default: 0, ':hover': 1 } } })",
				'stylex.create({ opacity: { scale: 0.5 } })',
				'stylex.create({ disabled: { opacity: effects.dimmedOpacity } })',
				'stylex.create({ fade: progress => ({ opacity: progress > 0.5 ? 1 : 0 }) })',
			],
			invalid: [
				{ code: 'stylex.create({ dimmed: { opacity: 0.5 } })', errors: 1 },
				{ code: 'stylex.create({ fade: active => ({ opacity: active ? 1 : 0.5 }) })', errors: 1 },
				{ code: 'stylex.defineConsts({ dimmedOpacity: 0.5 })', errors: 1 },
				{ code: "stylex.create({ label: { opacity: { default: '50%' } } })", errors: 1 },
				{ code: "stylex.keyframes({ '50%': { opacity: 0.5 } })", errors: 1 },
			],
		}),
	).not.toThrow();
});
