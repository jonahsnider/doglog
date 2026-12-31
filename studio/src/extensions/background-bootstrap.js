/** @param {unknown} value
 * @returns {value is {default:{start:(port:MessagePort)=>void}}}
 */
function isBackground(value) {
	if (value === null || typeof value !== 'object' || !('default' in value)) {
		return false;
	}
	const worker = value.default;
	return worker !== null && typeof worker === 'object' && 'start' in worker && typeof worker.start === 'function';
}

/** @param {MessageEvent<{bundle:Uint8Array<ArrayBuffer>,port:MessagePort}>} event */
function initializeBackground({ data: { bundle, port } }) {
	/** @param {unknown} error */
	function fail(error) {
		port.postMessage({ type: 'fatal', message: String(error).slice(0, 4096) });
	}
	self.addEventListener('error', (event) => fail(event.message));
	self.addEventListener('unhandledrejection', (event) => fail(event.reason));
	const url = URL.createObjectURL(new Blob([bundle], { type: 'text/javascript' }));
	async function load() {
		try {
			/** @type {unknown} */
			const module = await import(url);
			if (!isBackground(module)) {
				throw new TypeError('Export a default background worker with defineBackground().');
			}
			module.default.start(port);
		} catch (error) {
			fail(error);
		} finally {
			URL.revokeObjectURL(url);
		}
	}
	void load();
}
self.addEventListener('message', initializeBackground, { once: true });
