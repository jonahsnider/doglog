// oxlint-disable landmines/no-test-doubles -- Node has no WebView request interceptor.
import { expect, test, vi } from 'vite-plus/test';
import { storageBytes } from './ios-storage';

test('mobile storage preserves binary data and rejects incomplete WebView transfers', async ({ onTestFinished }) => {
	onTestFinished(() => {
		vi.unstubAllGlobals();
	});
	const bytes = new Uint8Array([0, 255, 128]);
	vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
		init.signal?.throwIfAborted();
		expect(url).toBe('/storage/log');
		return new Response(bytes);
	});
	expect(new Uint8Array(await storageBytes({ token: 'log', size: 3 }))).toEqual(bytes);
	await expect(storageBytes({ token: 'log', size: 4 })).rejects.toThrow('downloaded file');
	await expect(storageBytes({ token: 'log', size: 3 }, AbortSignal.abort())).rejects.toMatchObject({
		name: 'AbortError',
	});
	vi.stubGlobal('fetch', () => new Response(null, { status: 404 }));
	await expect(storageBytes({ token: 'missing', size: 0 })).rejects.toThrow('downloaded file');
});
