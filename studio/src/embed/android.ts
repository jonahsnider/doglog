// Android exposes this port only to the bundled pages and accepts messages only from the main frame.
declare const Android: { postMessage(message: string): void };
type Api = Record<string, (...args: unknown[]) => unknown>;
declare const studio: Api & { robotDownloads: Api };
declare const studioCloud: Api;

export function startAndroidBridge() {
	if (!('Android' in window)) {
		return;
	}
	const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
	const port = Android;
	let next = 0;
	function send(type: string, data?: unknown, id?: number) {
		port.postMessage(JSON.stringify({ type, data, id }));
	}
	function handler(type: string) {
		return { postMessage: (data: unknown) => send(type, data) };
	}
	function request(type: string) {
		return {
			postMessage: (data: unknown) =>
				new Promise((resolve, reject) => {
					pending.set(++next, { resolve, reject });
					send(type, data, next);
				}),
		};
	}
	const messageHandlers = {
		revealEntry: undefined as ReturnType<typeof handler> | undefined,
		optionsSheet: handler('optionsSheet'),
		videoFile: request('videoFile'),
		cloudState: handler('library'),
		cloudSignIn: request('signIn'),
		ntSocket: handler('nt'),
		robotEnabled: handler('enabled'),
		relay: handler('relay'),
		storage: request('storage'),
		camera: request('camera'),
	};
	Object.assign(window, {
		webkit: { messageHandlers },
		reply(id: number, value: unknown, error: string | null) {
			const promise = pending.get(id);
			pending.delete(id);
			if (error === null) {
				promise?.resolve(value ?? undefined);
			} else {
				promise?.reject(new Error(error));
			}
		},
		async invokeStudio(id: number, method: string, args: unknown[]) {
			try {
				if (method === 'show') {
					const [owner, index, zoomed] = args.splice(-3);
					messageHandlers.revealEntry = handler('revealEntry');
					args.push(
						(changes: unknown) => send('widget', { owner, changes }),
						index,
						zoomed,
						() => send('unlock', owner),
						owner,
					);
				}
				if (method === 'watchPlayback') {
					args.push((state: unknown) => send('playback', state));
				}
				const api = 'studioCloud' in window ? studioCloud : studio;
				const command =
					method === 'watchRobot'
						? studio.robotDownloads['watch']
						: method === 'plan'
							? studio.robotDownloads['plan']
							: api[method];
				if (!command) {
					throw new Error('Unknown Studio command.');
				}
				const value = await command(...args);
				if (id !== 0) {
					send('result', value, id);
				}
			} catch (error) {
				send('error', error instanceof Error ? error.message : String(error), id);
			}
		},
	});
	addEventListener('studio-ready', () => send('ready'));
}
