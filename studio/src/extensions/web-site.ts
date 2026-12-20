import shim from 'es-module-shims?raw';
import { lookup } from 'mrmime';
import bootstrap from './web-site-bootstrap.js?raw';

// Opaque frames can't use Studio's service worker or its blob URLs. Only trusted
// loader code enters srcdoc. The package crosses into the frame as data.
export function mountWebSite(frame: HTMLIFrameElement, files: Record<string, Uint8Array>, entry: string): () => void {
	const token = crypto.randomUUID();
	function ready(event: MessageEvent) {
		if (event.source !== frame.contentWindow || event.data !== token) {
			return;
		}
		window.removeEventListener('message', ready);
		const types = Object.fromEntries(Object.keys(files).map((path) => [path, lookup(path)]));
		event.ports[0]!.postMessage({ files, types, entry, shim });
		event.ports[0]!.close();
	}
	window.addEventListener('message', ready);
	frame.srcdoc = `<!doctype html><script type="module">const token = "${token}";${bootstrap}</script>`;
	return () => {
		window.removeEventListener('message', ready);
		frame.removeAttribute('srcdoc');
	};
}
