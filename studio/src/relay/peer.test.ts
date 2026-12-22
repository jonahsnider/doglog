import { expect, test } from 'vite-plus/test';
import { createTeamSecret, plainCodec, secretCodec } from '@/cloud/team-secret';
import { fakeNt } from '@/data/fake-nt';
import { sharingPrefix } from '@/sharing/topics';
import { directRobot, trackDirectRobot } from './direct';
import { decodeSignal, encodeSignal } from './peer';

test('a team without a secret can exchange a session description', async () => {
	const codec = plainCodec(0);
	const offer = await encodeSignal(codec, 'offer', 'v=0');
	expect(await decodeSignal(codec, 'offer', offer)).toBe('v=0');
});

test('encrypted descriptions cannot be reused for another direction or pair', async () => {
	const codec = await secretCodec('team', createTeamSecret(), 1);
	const offer = await encodeSignal(codec, 'pair:offer', 'v=0');
	expect(await decodeSignal(codec, 'pair:offer', offer)).toBe('v=0');
	await expect(decodeSignal(codec, 'pair:answer', offer)).rejects.toMatchObject({ name: 'OperationError' });
	await expect(decodeSignal(codec, 'other:offer', offer)).rejects.toMatchObject({ name: 'OperationError' });
});

test('only a persistent identity on the live robot survives until invalidated', ({ onTestFinished }) => {
	const { nt, subscriptions } = fakeNt();
	const name = `${sharingPrefix}identity`;
	onTestFinished(trackDirectRobot(nt, 'robot.local'));
	const listener = subscriptions.get(name)?.listener;
	const topic = { name, type: 'string', properties: { robotId: 'A', persistent: true } };
	listener?.announce?.({ ...topic, properties: { robotId: 'B', persistent: false } });
	listener?.announce?.({ ...topic, name: `${name}/other` });
	expect(directRobot.get()).toBeUndefined();
	listener?.announce?.(topic);
	expect(directRobot.get()).toEqual({ host: 'robot.local', robotId: 'A' });
	listener?.properties?.(name, { persistent: null });
	expect(directRobot.get()).toBeUndefined();
	listener?.announce?.(topic);
	listener?.unannounce?.(name);
	expect(directRobot.get()).toBeUndefined();
});
