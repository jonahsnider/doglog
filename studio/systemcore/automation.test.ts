import { expect, test, vi } from 'vite-plus/test';
import { controlState } from './automation';
import { finishedLogs } from './upload';
import { rsa, seal, unseal } from '@/systemcore/provision';

test('uploads wait for ten observed disabled seconds and field attachment stops both services', ({
	onTestFinished,
}) => {
	vi.useFakeTimers();
	onTestFinished(() => {
		vi.useRealTimers();
	});
	const state = controlState();
	const word = new Uint8Array(8);
	vi.advanceTimersByTime(15000);
	expect(state.uploads()).toBe(false);
	state.set(word);
	vi.advanceTimersByTime(9999);
	expect(state.uploads()).toBe(false);
	state.set(word);
	vi.advanceTimersByTime(1);
	expect(state.uploads()).toBe(true);
	word[7] = 4;
	state.set(word);
	expect(state.uploads()).toBe(false);
	expect(state.relay()).toBe(true);
	word[7] = 16;
	state.set(word);
	expect(state.relay()).toBe(false);
	state.set(null);
	vi.advanceTimersByTime(10000);
	expect(state.uploads()).toBe(false);
});

test('holds all parts of the current run until a later run or boot', () => {
	const file = {
		name: 'WPILIB_20270315_143000_CAPH_Q12.wpilog',
		volume: 'USB',
		revision: '1',
		modified: 100,
		size: 400,
		recent: false,
	};
	const second = { ...file, name: 'WPILIB_20270315_143000_CAPH_Q12.2.wpilog' };
	const older = { ...file, name: 'WPILIB_20270315_141000_CAPH_Q11.wpilog' };
	expect(finishedLogs([file, second, older], 50)).toEqual([{ file: older, path: `2027/CAPH/Q11/${older.name}` }]);
	expect(finishedLogs([file, second], 200)).toHaveLength(2);
	expect(finishedLogs([{ ...file, recent: true }], 200)).toHaveLength(0);
});

const create = () =>
	crypto.subtle.generateKey({ ...rsa, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, [
		'encrypt',
		'decrypt',
	]);
test('only the selected installation can open settings and altered ciphertext is rejected', async () => {
	const keys = await create();
	const key = Buffer.from(await crypto.subtle.exportKey('spki', keys.publicKey)).toString('base64');
	const config = { linkId: 'link', teamId: 'team', epoch: 0, zone: 'UTC', signalKey: 'key' };
	const sealed = await seal(key, config);
	expect(await unseal(keys.privateKey, sealed)).toEqual(config);
	await expect(unseal((await create()).privateKey, sealed)).rejects.toMatchObject({ name: 'OperationError' });
	const data = new Uint8Array(sealed);
	data[270] = data[270]! ^ 1;
	await expect(unseal(keys.privateKey, sealed)).rejects.toMatchObject({ name: 'OperationError' });
});
