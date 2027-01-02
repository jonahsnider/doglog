// Sends Studio's widget code and data to an extension's frame, where the widgets run, see the extension-ui spec.
// Nothing the frame sends is run or shown here. It can only ask for the widgets' own files and the extension's, watch entries the extension
// can already read, and move the timeline.
import * as z from 'zod';
import { connectScope } from './host-scope';
import loader from './loader.js?raw';
import { type RendererManifest, rendererProtocol } from './manifest';
import { rendererDownloadError, type RendererFile, type RendererStart } from './protocol';

const frameRequestSchema = z.union([
	z.object({ type: z.literal('file'), name: z.string() }),
	z.object({ type: z.literal('scope'), port: z.instanceof(MessagePort) }),
]);

const base = `${import.meta.env.BASE_URL}widgets/`;
let manifestPromise: Promise<RendererManifest> | undefined;

async function read(url: string): Promise<Response> {
	const response = await fetch(url);
	// The desktop app and dev server answer missing files with the app's page
	if (!response.ok || response.headers.get('Content-Type')?.startsWith('text/html') === true) {
		throw new Error(`Couldn't load ${url}`);
	}
	return response;
}

function loadManifest(): Promise<RendererManifest> {
	if (!manifestPromise) {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Studio's own build wrote it
		manifestPromise = read(`${base}manifest.json`).then((response) => response.json() as Promise<RendererManifest>);
		// Asked for again by the next widget, ex. once the device is back online
		manifestPromise.catch(() => {
			manifestPromise = undefined;
		});
	}
	return manifestPromise;
}

async function readFile(manifest: RendererManifest, name: string): Promise<ArrayBuffer | undefined> {
	const place = Object.hasOwn(manifest.files, name) ? manifest.files[name] : undefined;
	if (place === undefined) {
		return undefined;
	}
	const root = { widgets: base, app: import.meta.env.BASE_URL, website: 'https://doglog.studio/' }[place];
	try {
		return await (await read(root + name)).arrayBuffer();
	} catch {
		return undefined;
	}
}

/** Lets a frame load Studio's widgets over `port`. Call `refresh` when `isShown` changes. */
export function connectRenderer(port: MessagePort, extensionId: string, isShown: () => boolean) {
	const scopes = new Set<ReturnType<typeof connectScope>>();
	let disposed = false;

	async function sendFile(manifest: RendererManifest, name: string): Promise<void> {
		const data = await readFile(manifest, name);
		if (!disposed) {
			port.postMessage({ name, data } satisfies RendererFile, data ? [data] : []);
		}
	}
	async function start(): Promise<void> {
		let reply: RendererStart;
		try {
			const manifest = await loadManifest();
			if (disposed) {
				return;
			}
			if (manifest.protocol === rendererProtocol) {
				port.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
					const { data: request } = frameRequestSchema.safeParse(data);
					if (request?.type === 'scope') {
						const scope = connectScope(request.port, extensionId, isShown, () => {
							scopes.delete(scope);
						});
						scopes.add(scope);
					} else if (request) {
						const { name } = request;
						void sendFile(manifest, name);
					}
				});
				reply = { manifest, loader };
			} else {
				reply = { error: 'Reload Studio to finish updating it, then this widget can load.' };
			}
		} catch {
			reply = { error: rendererDownloadError };
		}
		if (!disposed) {
			port.postMessage(reply);
			port.start();
		}
	}
	void start();
	return {
		refresh(): void {
			for (const scope of scopes) {
				scope.schedule();
			}
		},
		dispose(): void {
			disposed = true;
			for (const scope of scopes) {
				scope.dispose();
			}
			port.close();
		},
	};
}
