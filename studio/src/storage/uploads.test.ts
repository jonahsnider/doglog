// oxlint-disable landmines/no-test-doubles -- Node has no native web view or storage message handler.
import { afterEach, expect, test, vi } from 'vite-plus/test';
import type { TeamStorage } from './team-storage';

vi.stubEnv('VITE_CONVEX_URL', 'https://example.invalid');
vi.stubEnv('VITE_DOGLOG_IOS_RENDERER', '1');
vi.stubGlobal('location', new URL('studio://localhost/embed/index.html?cloud'));
const { SftpStorage } = await import('./client');
const { statusStore, uploadNativeLogs } = await import('./uploads');
const { teamStorageStore } = await import('./team-storage');
const { pendingChangesStore } = await import('./cloud-runs');

const team: TeamStorage = {
	teamId: 'team',
	connection: { kind: 'sftp', host: 'example.invalid', port: 22, username: 'test', root: '' },
};
const log = {
	fingerprint: 'ab'.repeat(32),
	localPath: 'opaque/handle',
	name: 'WPILIB_20990313_231204_CAPH_Q18.wpilog',
	size: 100,
};
afterEach(() => {
	teamStorageStore.set(null);
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

function storage(
	onTransfer: (message: { action: string }) => Promise<void>,
	files: { path: string; size: number }[] = [],
) {
	function postMessage(message: { action: string }) {
		return message.action === 'list' ? Promise.resolve(files) : onTransfer(message);
	}
	vi.stubGlobal('webkit', { messageHandlers: { storage: { postMessage } } });
}

test('a native upload uses the selected handle and queues metadata only after storage finishes', async () => {
	teamStorageStore.set(team);
	const path = `2099/CAPH/Q18/${log.name}`;
	const messages: unknown[] = [];
	function postMessage(message: unknown) {
		messages.push(message);
		expect(statusStore.get()).toMatchObject({ type: 'uploading', name: log.name, size: 100, uploaded: 0 });
		expect(pendingChangesStore.get()).toEqual([]);
		return Promise.resolve();
	}
	storage(postMessage);
	expect(await uploadNativeLogs([log], team, new AbortController().signal)).toBe(1);
	expect(messages).toMatchObject([{ action: 'upload', localPath: log.localPath, path }]);
	expect(pendingChangesStore.get()).toMatchObject([
		{ teamId: 'team', change: { type: 'add', kind: 'log', path, size: 100, details: { event: 'CAPH', match: 'Q18' } } },
	]);
	expect(statusStore.get()).toEqual({ type: 'up-to-date' });
});

test('a failed upload rejects without retrying or starting the next file', async () => {
	teamStorageStore.set(team);
	const messages: unknown[] = [];
	function postMessage(message: unknown) {
		messages.push(message);
		return Promise.reject(new Error('Disconnected'));
	}
	storage(postMessage);
	await expect(
		uploadNativeLogs([log, { ...log, name: 'another.hoot' }], team, new AbortController().signal),
	).rejects.toThrow('Disconnected');
	expect(messages).toHaveLength(1);
	expect(pendingChangesStore.get()).toEqual([]);
	expect(statusStore.get()).toMatchObject({ type: 'error', waiting: 2 });
});

test('losing access during transfer cancels the batch without publishing metadata', async () => {
	teamStorageStore.set(team);
	const controller = new AbortController();
	const actions: string[] = [];
	function postMessage({ action }: { action: string }) {
		actions.push(action);
		controller.abort(new Error('Cloud access changed.'));
		return Promise.resolve();
	}
	storage(postMessage);
	await expect(uploadNativeLogs([log], team, controller.signal)).rejects.toThrow('Cloud access changed.');
	expect(actions).toEqual(['upload', 'cancel']);
	expect(pendingChangesStore.get()).toEqual([]);
});

test('read-only storage and invalid names fail before upload', async () => {
	const signal = new AbortController().signal;
	await expect(
		uploadNativeLogs([log], { ...team, connection: { ...team.connection, restriction: 'read-only' } }, signal),
	).rejects.toThrow('read-only');
	expect(statusStore.get()).toEqual({ type: 'read-only' });
	await expect(uploadNativeLogs([{ ...log, name: '../log.wpilog' }], team, signal)).rejects.toThrow('valid log');
});

test('a larger log replaces the smaller copy where the team moved it', async () => {
	teamStorageStore.set(team);
	const path = `moved/${log.name}`;
	const messages: unknown[] = [];
	storage(
		(message) => {
			messages.push(message);
			return Promise.resolve();
		},
		[{ path, size: 50 }],
	);
	expect(await uploadNativeLogs([log], team, new AbortController().signal)).toBe(1);
	expect(messages).toMatchObject([{ action: 'upload', path }]);
	expect(pendingChangesStore.get()).toMatchObject([{ change: { path, size: 100 } }]);
});

test.each([100, 150])('a stored copy of %i bytes prevents a redundant or shorter upload', async (size) => {
	teamStorageStore.set(team);
	storage(
		() => Promise.reject(new Error('Unexpected transfer')),
		[
			{ path: `moved/${log.name}`, size },
			{ path: `other/${log.name}`, size: 10 },
		],
	);
	expect(await uploadNativeLogs([log], team, new AbortController().signal)).toBe(0);
	expect(pendingChangesStore.get()).toEqual([]);
	expect(statusStore.get()).toEqual({ type: 'up-to-date' });
});

test('a mixed selection counts only transfers that reached storage', async () => {
	teamStorageStore.set(team);
	storage(() => Promise.resolve(), [{ path: 'moved/another.hoot', size: 100 }]);
	const selected = [log, { ...log, name: 'another.hoot', localPath: 'other/handle' }];
	expect(await uploadNativeLogs(selected, team, new AbortController().signal)).toBe(1);
});

test('duplicate destinations reject the whole selection before writing', async () => {
	await expect(
		uploadNativeLogs([log, { ...log, localPath: 'other/handle' }], team, new AbortController().signal),
	).rejects.toThrow('one copy');
});

test('a failed listing stops the upload before it can overwrite an unknown copy', async () => {
	const actions: string[] = [];
	function postMessage({ action }: { action: string }) {
		actions.push(action);
		return Promise.reject(new Error('Listing unavailable'));
	}
	vi.stubGlobal('webkit', { messageHandlers: { storage: { postMessage } } });
	await expect(uploadNativeLogs([log], team, new AbortController().signal)).rejects.toThrow('Listing unavailable');
	expect(actions).toEqual(['list']);
});

test('multipart retries follow the content and final destination across temporary handles', async ({
	onTestFinished,
}) => {
	const upload = vi.spyOn(SftpStorage.prototype, 'upload');
	onTestFinished(() => upload.mockRestore());
	const path = `moved/${log.name}`;
	async function identity(file: typeof log, destination = path, teamId = team.teamId) {
		const current = { ...team, teamId };
		teamStorageStore.set(current);
		storage(() => Promise.resolve(), [{ path: destination, size: 1 }]);
		await uploadNativeLogs([file], current, new AbortController().signal);
		return upload.mock.lastCall![1].id;
	}
	const original = await identity(log);
	expect(await identity({ ...log, localPath: 'new/handle' })).toBe(original);
	expect(await identity({ ...log, fingerprint: 'c'.repeat(64) })).not.toBe(original);
	expect(await identity({ ...log, size: 101 })).not.toBe(original);
	expect(await identity(log, `another/${log.name}`)).not.toBe(original);
	expect(await identity(log, path, 'another-team')).not.toBe(original);
});

test.each(['', 'a'.repeat(63), 'A'.repeat(64), 'z'.repeat(64)])(
	'invalid native fingerprint %s is rejected before storage access',
	async (fingerprint) => {
		await expect(uploadNativeLogs([{ ...log, fingerprint }], team, new AbortController().signal)).rejects.toThrow(
			'valid log',
		);
	},
);
