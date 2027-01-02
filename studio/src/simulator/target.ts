import { robotCodePort } from '@/nt/client';
import { sessionAt, sessionName } from './session';
import { simulatorHost } from '@/robot-target';

/** Sandbox port forwarding often gives users an HTTPS link for each port. Keep any proxy path. */
export function websocketBase(input: string): string | undefined {
	const value = input.trim();
	if (!/^(?:https?|wss?):\/\/[^/]/iu.test(value) || /[?#\\\s]/u.test(value)) {
		return undefined;
	}
	const url = URL.parse(value);
	if (!url || url.username || url.password) {
		return undefined;
	}
	url.protocol = url.protocol.replace('http', 'ws');
	return url.href.replace(/\/+$/u, '');
}

// Keep watch mode in the recording identity, even when the URL matches configured controls.
export function watchAddress(host: string): string | undefined {
	return host.startsWith('watch:') ? host.slice('watch:'.length) : undefined;
}

export function simulatorAddress({
	host = simulatorHost,
	port,
}: {
	host?: string | undefined;
	port?: number | undefined;
}): string {
	if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) {
		throw new Error('Use a port from 1 to 65535.');
	}
	const value = host.trim();
	const url = websocketBase(value);
	if (url !== undefined) {
		if (port === undefined) {
			return url;
		}
		const endpoint = new URL(url);
		endpoint.port = String(port);
		return websocketBase(endpoint.href)!;
	}
	const name = value.includes(':') && !value.startsWith('[') ? `[${value}]` : value;
	const base = websocketBase(`ws://${name}:${String(port ?? robotCodePort)}`);
	if (base === undefined || /[/@]/u.test(value)) {
		throw new Error('Enter a simulator hostname, IP address, or WebSocket URL.');
	}
	return base;
}

export function isRemoteSimulator(host: string): boolean {
	return watchAddress(host) !== undefined || host.startsWith('wss://') || host.startsWith('ws://');
}

export function isSimulator(host: string): boolean {
	return !STUDIO_SYSTEMCORE && (host === simulatorHost || isRemoteSimulator(host) || sessionName(host) !== undefined);
}

export function controlsUrl(host: string, ntUrl: string, halSimUrl: string): string | undefined {
	if (host === simulatorHost) {
		return `ws://${simulatorHost}:3300/wpilibws`;
	}
	if (host !== websocketBase(ntUrl)) {
		return undefined;
	}
	const base = websocketBase(halSimUrl);
	if (base === undefined || base.endsWith('/wpilibws')) {
		return base;
	}
	return `${base}/wpilibws`;
}

export function controlsTarget(host: string | undefined, ntUrl: string, halSimUrl: string) {
	if (host === undefined) {
		return { url: undefined, watch: false };
	}
	const session = sessionAt(host);
	return session ? { url: session.halSimUrl, watch: true } : { url: controlsUrl(host, ntUrl, halSimUrl), watch: false };
}
