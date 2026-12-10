// Workers refuse to make random values while modules load, so the dashboard modules agent commands use can't either
import { expect, test, vi } from 'vite-plus/test';

test('agent commands load without making random values', async () => {
	const refuse = () => {
		throw new Error('Made random values while loading');
	};
	vi.spyOn(crypto, 'getRandomValues').mockImplementation(refuse);
	vi.spyOn(crypto, 'randomUUID').mockImplementation(refuse);
	try {
		await expect(import('./dashboards')).resolves.toBeDefined();
	} finally {
		vi.restoreAllMocks();
	}
});
