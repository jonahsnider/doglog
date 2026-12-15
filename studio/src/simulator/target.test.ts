import { expect, test } from 'vite-plus/test';
import { controlsUrl, websocketBase } from './target';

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
