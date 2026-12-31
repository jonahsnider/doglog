import backgroundBootstrap from './background-bootstrap.js?raw';
import { supportsExtensions } from '@/embed/mode';
import commandBootstrap from './command-bootstrap.js?raw';
import processorBootstrap from './processor-bootstrap.js?raw';
import bootstrap from './parser-bootstrap.js?raw';
import host from './parser-frame.js?raw';

// Check the frame's policy inside the actual worker before sending it any third-party code.
const probe = (network: boolean) => `
if (self.origin !== 'null') {
	throw new Error('Parser isolation unavailable');
}
// Some opaque workers still expose Cache Storage. Remove the getter itself
// and prevent the bundle from creating a fresh worker with unrestricted globals.
for (const key of ['caches', 'Worker', 'SharedWorker', 'ShadowRealm']) {
	for (let object = self; object; object = Object.getPrototypeOf(object)) {
		if (!Reflect.deleteProperty(object, key)) throw new Error('Parser isolation unavailable');
	}
	if (key in self) throw new Error('Parser isolation unavailable');
}
await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
try {
	indexedDB.open('parser-probe');
	throw new Error('Storage available');
} catch (error) {
	if (error.name !== 'SecurityError') throw error;
}
const checks = await Promise.allSettled([
	${network ? '' : "fetch('data:,probe'),"}
	import('data:text/javascript,'),
	(async () => caches.keys())(),
	(async () => navigator.storage.getDirectory())(),
]);
if (checks.some(check => check.status === 'fulfilled')) {
	throw new Error('Parser policy unavailable');
}
// A data URL worker may be unable to import even its own blob modules.
const moduleUrl = URL.createObjectURL(new Blob(['export default true'], {type: 'text/javascript'}));
try {
	await import(moduleUrl);
	self.postMessage('ready');
} catch {
	self.postMessage('needs-blob-worker');
} finally {
	URL.revokeObjectURL(moduleUrl);
}
`;

export function startParserSandbox(bundle: Uint8Array, signal: AbortSignal) {
	return startSandbox(bundle, signal, 'log parser', bootstrap);
}

export function startProcessorSandbox(bundle: Uint8Array, signal: AbortSignal) {
	return startSandbox(bundle, signal, 'processor', processorBootstrap);
}

export function startCommandSandbox(bundle: Uint8Array, signal: AbortSignal) {
	return startSandbox(bundle, signal, 'command', commandBootstrap);
}
export function startBackgroundSandbox(bundle: Uint8Array, signal: AbortSignal) {
	return startSandbox(bundle, signal, 'background worker', backgroundBootstrap);
}
async function startSandbox(
	bundle: Uint8Array,
	signal: AbortSignal,
	role: string,
	source: string,
): Promise<MessagePort> {
	const network = role !== 'log parser';
	signal.throwIfAborted();
	if (!supportsExtensions || !window.isSecureContext || !('sandbox' in HTMLIFrameElement.prototype)) {
		throw new Error(`Studio cannot run ${role}s here. Use the desktop app or doglog.studio.`);
	}

	const frame = document.createElement('iframe');
	frame.hidden = true;
	frame.sandbox.add('allow-scripts');
	const token = crypto.randomUUID();
	frame.srcdoc = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${token}' blob: 'wasm-unsafe-eval'; worker-src data: blob:; connect-src ${network ? 'https: http: wss: ws:' : "'none'"}; base-uri 'none'">
<script nonce="${token}" type="module">const token = "${token}";${host}</script>`;

	let timeout: number | undefined;
	try {
		return await new Promise<MessagePort>((resolve, reject) => {
			let control: MessagePort | undefined;
			let parser: MessagePort | undefined;
			timeout = window.setTimeout(() => stop(new Error(`The ${role} took too long to start.`)), 10000);

			function stop(reason: Error) {
				window.removeEventListener('message', connect);
				signal.removeEventListener('abort', abort);
				parser?.close();
				control?.close();
				// Unloading the host terminates its worker even if the parser is stuck.
				frame.remove();
				reject(reason);
			}

			function abort() {
				stop(signal.reason instanceof Error ? signal.reason : new DOMException('Parser canceled.', 'AbortError'));
			}

			function connect(event: MessageEvent<unknown>) {
				if (event.source !== frame.contentWindow || event.data !== token) {
					return;
				}
				window.removeEventListener('message', connect);
				control = event.ports[0];
				if (event.origin !== 'null' || !control) {
					stop(new Error(`Studio could not start the ${role} because the browser did not sandbox it.`));
					return;
				}
				control.addEventListener(
					'message',
					(result) => {
						parser = result.ports[0];
						if (!parser) {
							stop(new Error(`Studio could not start the ${role}.`));
							return;
						}

						resolve(parser);
					},
					{ once: true },
				);
				control.start();
				const bytes = new Uint8Array(bundle);
				control.postMessage({ source: `${source}\n${probe(network)}`, bundle: bytes }, [bytes.buffer]);
			}

			signal.addEventListener('abort', abort);
			window.addEventListener('message', connect);
			document.body.append(frame);
		});
	} finally {
		window.clearTimeout(timeout);
	}
}
