/** @typedef {import('../../../packages/extension-sdk/src/processor').DataProcessor} Processor */
/** @typedef {import('../../../packages/extension-sdk/src/processor').ProcessorSample} Sample */

/** @param {unknown} value
 * @returns {value is {default: Processor}}
 */
function isProcessorModule(value) {
	if (typeof value !== 'object' || !value || !('default' in value)) {
		return false;
	}
	const processor = value.default;
	return (
		typeof processor === 'object' &&
		processor !== null &&
		'process' in processor &&
		typeof processor.process === 'function'
	);
}

/** @param {MessageEvent<{bundle:Uint8Array<ArrayBuffer>,port:MessagePort}>} event */
async function startProcessor({ data: { bundle, port } }) {
	const send = port.postMessage.bind(port);
	/** @param {unknown} error */
	const fail = (error) => send({ kind: 'error', message: String(error).slice(0, 4096) });
	const url = URL.createObjectURL(new Blob([bundle], { type: 'text/javascript' }));
	try {
		/** @type {unknown} */
		const module = await import(url);
		if (!isProcessorModule(module)) {
			throw new TypeError('Export a default processor with a process function.');
		}
		const processor = module.default;
		/** @param {Sample[]} samples */
		const processBatch = async (samples) => {
			const results = [];
			/** @type {{group:string, annotation:import('../../../packages/extension-sdk/src/processor').TimelineAnnotation}[]} */
			const annotations = [];
			/** @type {{name:string, time:number, shapes:readonly import('../../../packages/extension-sdk/src/processor').FieldShape[]}[]} */
			const overlays = [];
			for (const sample of samples) {
				// oxlint-disable no-await-in-loop -- Stateful processors must see samples in order.
				// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Each result can depend on the previous sample.
				const result = await processor.process(
					sample,
					(group, annotation) => {
						annotations.push({ group, annotation: structuredClone(annotation) });
					},
					(name, shapes) => {
						overlays.push({ name, time: sample.time, shapes: structuredClone(shapes) });
					},
				);
				// oxlint-enable no-await-in-loop
				results.push(result === undefined ? undefined : structuredClone(result));
			}
			send({ kind: 'results', results, annotations, overlays });
		};
		/** @param {MessageEvent<Sample[]>} event */
		const receive = ({ data }) => {
			void processBatch(data).catch(fail);
		};
		port.addEventListener('message', receive);
		port.start();
		send({ kind: 'ready' });
	} catch (error) {
		fail(error);
	} finally {
		URL.revokeObjectURL(url);
	}
}
/** @param {MessageEvent<{bundle:Uint8Array<ArrayBuffer>,port:MessagePort}>} event */
function initializeProcessor(event) {
	void startProcessor(event);
}
self.addEventListener('message', initializeProcessor, { once: true });
