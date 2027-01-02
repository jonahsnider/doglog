import { expect, test } from 'vite-plus/test';
import { selectSession, sessionHost, sessionName } from './session';
import { controlsTarget, controlsUrl, simulatorAddress, websocketBase } from './target';

test('forwarded links keep TLS, custom ports and proxy prefixes', () => {
	expect(websocketBase(' https://Sim.example.com:8443/project/ ')).toBe('wss://sim.example.com:8443/project');
	expect(websocketBase('http://[::1]:5811/')).toBe('ws://[::1]:5811');
	expect(websocketBase('ws://localhost:5810')).toBe('ws://localhost:5810');
});

test('reject invalid and credential-bearing links as recording hosts', () => {
	for (const input of [
		'localhost',
		'https://',
		'ftp://sim.test',
		'wss://me:secret@sim.test',
		'https://sim.test?token=abc',
		'wss://sim.test/#fragment',
	]) {
		expect(websocketBase(input)).toBeUndefined();
	}
});

test('controls only follow their matching simulator and never fall back to local controls', () => {
	const nt = 'https://sim.test/';
	const host = 'wss://sim.test';
	const controls = 'wss://control.test/proxy';
	expect(controlsUrl(host, nt, controls)).toBe('wss://control.test/proxy/wpilibws');
	expect(controlsUrl(host, nt, 'https://control.test/wpilibws')).toBe('wss://control.test/wpilibws');
	expect(controlsUrl(host, nt, '')).toBeUndefined();
	expect(controlsUrl(host, nt, 'invalid')).toBeUndefined();
	expect(controlsUrl('wss://previous.test', nt, controls)).toBeUndefined();
	expect(controlsUrl('10.5.81.2', nt, controls)).toBeUndefined();
	expect(controlsUrl('localhost', nt, controls)).toBe('ws://localhost:3300/wpilibws');
});

test('a reused port cannot give a restored session control of another robot', () => {
	const original = { name: 'drive', project: '/robot', id: 'original', ntPort: 5811, halSimPort: 3301 };
	const host = sessionHost(original);
	selectSession({ ...original, id: 'replacement' });
	expect(sessionName(host)).toBe('drive');
	expect(controlsTarget(host, '', '').url).toBeUndefined();
	selectSession(original);
	expect(controlsTarget(host, '', '')).toEqual({ url: 'ws://127.0.0.1:3301/wpilibws', watch: true });
});

test('watch targets default each field independently and preserve forwarded endpoints', () => {
	expect(simulatorAddress({})).toBe('ws://localhost:5810');
	expect(simulatorAddress({ port: 5811 })).toBe('ws://localhost:5811');
	expect(simulatorAddress({ host: '::1' })).toBe('ws://[::1]:5810');
	expect(simulatorAddress({ host: 'sim.test', port: 5812 })).toBe('ws://sim.test:5812');
	expect(simulatorAddress({ host: 'https://sim.test/proxy' })).toBe('wss://sim.test/proxy');
	expect(simulatorAddress({ host: 'https://sim.test:8888/proxy', port: 5812 })).toBe('wss://sim.test:5812/proxy');
	for (const host of ['', 'user@host', 'ws://user:secret@host', 'sim.test/path', 'ws://host?secret']) {
		expect(() => simulatorAddress({ host })).toThrow('hostname');
	}
	for (const port of [0, 65536, 1.5]) {
		expect(() => simulatorAddress({ port })).toThrow('port');
	}
});
