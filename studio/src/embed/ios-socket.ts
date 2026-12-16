// Only the standalone renderer installs this transport. NT still owns clock sync, subscriptions and reconnects.
type Request =
	| { action: 'open'; id: number; url: string; protocols: string[] }
	| { action: 'send'; id: number; data: string; binary: boolean }
	| { action: 'close'; id: number };

declare const webkit: { messageHandlers: { ntSocket: { postMessage(request: Request): void } } };

function post(request: Request) {
	// oxlint-disable-next-line unicorn/require-post-message-target-origin -- A native script handler, not another window
	webkit.messageHandlers.ntSocket.postMessage(request);
}

type SocketEvent = { id: number; type: 'open' | 'message' | 'close'; data: string; binary: boolean };
const sockets = new Map<number, NtSocket>();
let nextId = 0;

export function encodeBase64(bytes: Uint8Array): string {
	let text = '';
	// Large publishes exceed the argument limit if the whole array is spread into one call.
	for (let i = 0; i < bytes.length; i += 8192) {
		text += String.fromCodePoint(...bytes.subarray(i, i + 8192));
	}
	return btoa(text);
}

export function decode(data: string): ArrayBuffer {
	const text = atob(data);
	const bytes = new Uint8Array(text.length);
	for (let i = 0; i < text.length; i++) {
		bytes[i] = text.codePointAt(i)!;
	}
	return bytes.buffer;
}

/** The socket surface used by the NT client, including event listeners for publish acknowledgements. */
class NtSocket extends EventTarget {
	readonly id = nextId++;
	readyState: number = WebSocket.CONNECTING;
	protocol = '';
	onopen?: () => void;
	onmessage?: (event: MessageEvent) => void;
	onclose?: (event: CloseEvent) => void;

	constructor(url: string, protocols: string[]) {
		super();
		this.addEventListener('open', () => this.onopen?.());
		this.addEventListener('message', (event) => {
			if (event instanceof MessageEvent) {
				this.onmessage?.(event);
			}
		});
		this.addEventListener('close', (event) => {
			if (event instanceof CloseEvent) {
				this.onclose?.(event);
			}
		});
		post({ action: 'open', id: this.id, url, protocols });
		sockets.set(this.id, this);
	}

	send(frame: string | Uint8Array) {
		if (this.readyState !== WebSocket.OPEN) {
			return;
		}
		const binary = typeof frame !== 'string';
		post({
			action: 'send',
			id: this.id,
			binary,
			data: binary ? encodeBase64(frame) : frame,
		});
	}

	close() {
		if (!sockets.delete(this.id)) {
			return;
		}
		this.readyState = WebSocket.CLOSING;
		post({ action: 'close', id: this.id });
		queueMicrotask(() => this.closed(1000));
	}

	closed(code: number) {
		this.readyState = WebSocket.CLOSED;
		this.dispatchEvent(new CloseEvent('close', { code }));
	}
}

export function socketEvents(events: SocketEvent[]): void {
	for (const { id, type, data, binary } of events) {
		const socket = sockets.get(id);
		if (!socket) {
			continue;
		}
		switch (type) {
			case 'open':
				socket.protocol = data;
				socket.readyState = WebSocket.OPEN;
				socket.dispatchEvent(new Event('open'));
				break;
			case 'message':
				socket.dispatchEvent(new MessageEvent('message', { data: binary ? decode(data) : data }));
				break;
			case 'close':
				sockets.delete(id);
				socket.closed(1006);
				break;
		}
	}
}

export function installSocket(): void {
	// The NT client constructs WebSocket directly. Leave unrelated sockets and the static ready states intact.
	globalThis.WebSocket = new Proxy(WebSocket, {
		construct(target, args: [string, string[]?]) {
			const [url, protocols] = args;
			return Array.isArray(protocols) && protocols.includes('networktables.first.wpi.edu')
				? new NtSocket(url, protocols)
				: new target(...args);
		},
	});
}
