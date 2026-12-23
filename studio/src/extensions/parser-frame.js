// Trusted code in the opaque document. Only the private parser port crosses
// from the worker to Studio. Never forward worker messages or errors.
const { port1, port2 } = new MessageChannel();
parent.postMessage(token, '*', [port2]);

function fail() {
	port1.postMessage(null);
}

// The blob must remain available until the module worker finishes loading.
/** @param {string} source */
function blobWorker(source) {
	const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
	const release = () => URL.revokeObjectURL(url);
	try {
		const worker = new Worker(url, { type: 'module' });
		worker.addEventListener('message', release, { once: true });
		worker.addEventListener('error', release, { once: true });
		return worker;
	} catch (error) {
		release();
		throw error;
	}
}

/** @param {string} source @param {Uint8Array<ArrayBuffer>} bundle */
function start(source, bundle, blob = false) {
	try {
		// Chromium cannot load a blob module worker from an opaque frame.
		const worker = blob
			? blobWorker(source)
			: new Worker(`data:text/javascript,${encodeURIComponent(source)}`, { type: 'module' });
		window.addEventListener('pagehide', () => worker.terminate(), { once: true });
		worker.addEventListener('error', fail, { once: true });
		worker.addEventListener(
			'message',
			({ data }) => {
				worker.removeEventListener('error', fail);
				if (!blob && data === 'needs-blob-worker') {
					worker.terminate();
					start(source, bundle, true);
					return;
				}
				if (data !== 'ready') {
					fail();
					return;
				}
				const { port1: port, port2: client } = new MessageChannel();
				worker.postMessage({ bundle, port }, [bundle.buffer, port]);
				port1.postMessage(null, [client]);
				port1.close();
			},
			{ once: true },
		);
	} catch {
		fail();
	}
}
/** @param {MessageEvent<{ source: string, bundle: Uint8Array<ArrayBuffer> }>} event */
function receive({ data }) {
	start(data.source, data.bundle);
}
port1.addEventListener('message', receive, { once: true });
port1.start();
