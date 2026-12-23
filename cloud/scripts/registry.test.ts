import { execa } from 'execa';
import { expect, test } from 'vite-plus/test';

test.each([
	{ CONVEX_DEPLOYMENT: 'prod:example' },
	{ CONVEX_DEPLOY_KEY: 'prod:example|test' },
	{ CONVEX_DEPLOYMENT_TOKEN: 'prod:example|test' },
])('registry refuses production configuration without --prod (%o)', async (config) => {
	const result = await execa(process.execPath, ['scripts/registry.ts', 'list'], {
		env: { CONVEX_DEPLOYMENT: '', CONVEX_DEPLOY_KEY: '', CONVEX_DEPLOYMENT_TOKEN: '', ...config },
		reject: false,
	});
	expect(result.exitCode).toBe(1);
	expect(result.stdout).toBe('');
	expect(result.stderr).toContain('--prod');
});
