// oxlint-disable max-lines -- The isolated worker loads this script as a single module.
/** @typedef {import('../../../packages/extension-sdk/src/parser').LogParser} Parser */
/** @typedef {import('../../../packages/extension-sdk/src/parser').LogWriter} Writer */
/** @typedef {{ name:string, type:string, timestamps:Float64Array|number[], values?: unknown, read?:()=>unknown, metadata?:object, timestampUnit?:string, ends?:Float64Array }} Column */
/** @typedef {{kind:string,index:number,file:File,prefix:Uint8Array,stream?:ReadableStream<Uint8Array<ArrayBuffer>>}} ParserCommand */
/** @param {unknown} value
 * @returns {value is {default:Parser}}
 */
function isParserModule(value) {
	if (typeof value !== 'object' || !value || !('default' in value)) {
		return false;
	}
	const parser = value.default;
	return typeof parser === 'object' && parser !== null && 'parse' in parser && typeof parser.parse === 'function';
}
// Snapshot properties once. A getter can return a different (much larger) value on a second read.
// Copy views so structured clone never sends their whole backing store.
const types = [Float64Array, Float32Array, Int32Array, Uint8Array, Uint16Array, Uint32Array];
const isView = ArrayBuffer.isView.bind(ArrayBuffer);
const isArray = Array.isArray;
const keys = Object.keys;
const get = Reflect.get;
const floor = Math.floor;
/** @type {(value:string, start:number, end:number)=>string} */
// oxlint-disable-next-line typescript/unbound-method -- Bind the intrinsic before running the bundle.
const slice = Function.prototype.call.bind(String.prototype.slice);
/** @param {unknown} value */
function bounded(value, budget = 4 * 1024 * 1024) {
	let remaining = budget;
	/** @param {unknown} item @param {number} depth @returns {unknown} */
	function copy(item, depth) {
		remaining -= 16;
		if (typeof item === 'string') {
			remaining -= item.length * 2;
		}
		if (remaining < 0 || depth > 64) {
			throw new Error('Parser output exceeds the message limit.');
		}
		if (
			item === null ||
			item === undefined ||
			typeof item === 'string' ||
			typeof item === 'boolean' ||
			typeof item === 'number'
		) {
			return item;
		}
		if (isView(item)) {
			// oxlint-disable-next-line typescript/prefer-for-of -- The bundle can replace the array iterator.
			for (let i = 0; i < types.length; i++) {
				const Type = types[i];
				if (item instanceof Type && item.buffer instanceof ArrayBuffer && item.length <= 65536) {
					const result = new Type(item);
					remaining -= result.byteLength;
					if (remaining >= 0) {
						return result;
					}
				}
			}
			throw new Error('Invalid or oversized parser buffer.');
		}
		if (isArray(item)) {
			/** @type {unknown[]} */
			const result = [];
			const length = item.length;
			if (length * 16 > remaining) {
				throw new Error('Parser array exceeds the message limit.');
			}
			for (let i = 0; i < length; i++) {
				result[i] = copy(item[i], depth + 1);
			}
			return result;
		}
		if (typeof item !== 'object' || Object.getPrototypeOf(item) !== Object.prototype) {
			throw new Error('Supply plain parser data.');
		}
		/** @type {Record<string, unknown>} */
		const result = { __proto__: null };
		for (const key of keys(item)) {
			remaining -= key.length * 2;
			result[key] = copy(get(item, key), depth + 1);
		}
		return result;
	}
	return copy(value, 0);
}

/** @param {unknown} value */
function text(value) {
	try {
		return slice(String(value), 0, 4096);
	} catch {
		return 'Invalid parser message.';
	}
}

// Each yield waits for another request. Deferred reads may still need the original buffers.
/** @param {Record<string,unknown>} batch */
function* parts(batch) {
	for (const field of ['timestamps', 'ends', 'values', 'codes']) {
		const target = field === 'codes' ? batch['values'] : batch;
		if (typeof target !== 'object' || target === null) {
			continue;
		}
		/** @type {unknown} */
		const input = get(target, field);
		if (
			!(
				isArray(input) ||
				input instanceof Float64Array ||
				input instanceof Float32Array ||
				input instanceof Int32Array ||
				input instanceof Uint8Array ||
				input instanceof Uint16Array ||
				input instanceof Uint32Array
			) ||
			input.length <= 65536
		) {
			continue;
		}
		for (let i = 0; i < input.length; i += 65536) {
			yield { kind: 'part', field, values: isArray(input) ? input.slice(i, i + 65536) : input.subarray(i, i + 65536) };
		}
		Reflect.set(target, field, undefined);
	}
}

/** @param {MessageEvent<{bundle:Uint8Array<ArrayBuffer>,port:MessagePort}>} event */
async function startParser({ data: { bundle, port } }) {
	const send = port.postMessage.bind(port);
	const listen = port.addEventListener.bind(port);
	const start = port.start.bind(port);
	const { port1, port2 } = new MessageChannel();
	const report = port1.postMessage.bind(port1);
	let logs = 0;
	let failures = 0;
	/** @param {string} method */
	const log =
		(method) =>
		(...args) => {
			if (++logs > 100) {
				return;
			}
			const level = method === 'warn' || method === 'error' ? method : 'info';
			report({
				level,
				message: text(
					args
						.slice(0, 16)
						.map((arg) => text(arg))
						.join(' '),
				),
			});
		};
	for (const method of ['log', 'debug', 'info', 'warn', 'error']) {
		console[method] = log(method);
	}
	/** @param {unknown} error */
	function failure(error) {
		let message = 'Parser failed.';
		let stack = '';
		try {
			message = text(error instanceof Error ? error.message : error);
			stack = error instanceof Error ? text(error.stack ?? '') : '';
		} catch {
			// A thrown object may have getters that also throw.
		}
		if (++failures <= 100) {
			report({ level: 'error', message: stack.length > 0 ? stack : message });
		}
		return { message, stack };
	}
	const fail = (error) => send({ kind: 'error', ...failure(error) });
	/** @type {(Column|undefined)[]} */
	const columns = [];
	/** @type {WeakMap<object,number>} */
	const clocks = new WeakMap();
	let nextClock = 0;
	/** @type {Map<string,{type:string, entry:ReturnType<Writer['createEntry']>}>} */
	const entries = new Map();
	let progress = -1;
	let warnings = 0;
	let schemas = 0;
	let detailsCount = 0;
	/** @param {Column} column */
	function add(column) {
		if (columns.length >= 65536) {
			throw new Error('Too many parser columns.');
		}
		columns.push(column);
	}
	/** @type {{clock:number,batch:object,chunks:Generator<unknown,void>}|undefined} */
	let pending;

	/** @type {Writer} */
	const writer = {
		createEntry(name, type, metadata) {
			const path = name.startsWith('/') ? name : `/${name}`;
			const previous = entries.get(path);
			if (previous) {
				if (previous.type !== type) {
					throw new Error(`Conflicting types for ${path}`);
				}
				return previous.entry;
			}
			/** @type {{name:string,type:string,timestamps:number[],values:unknown[]}|undefined} */
			let samples;
			/** @type {ReturnType<Writer['createEntry']>} */
			const entry = {
				append(timestamp, value) {
					if (!samples || samples.values.length === 16384) {
						samples = { name: path, type, metadata, timestamps: [], values: [] };
						add(samples);
					}
					samples.timestamps.push(timestamp);
					samples.values.push(value);
				},
				appendBatch(batch) {
					samples = undefined;
					add({ ...batch, name: path, type, metadata });
				},
			};
			entries.set(path, { type, entry });
			return entry;
		},
		registerColumn(column) {
			add(column);
		},
		registerStruct(name, specification) {
			if (++schemas > 256) {
				throw new Error('Too many parser schemas.');
			}
			send(bounded({ kind: 'schema', name, specification }, 65536));
		},
		setRecordingDetails(details) {
			if (++detailsCount > 100) {
				throw new Error('Too many recording updates.');
			}
			send(bounded({ kind: 'details', details }, 4096));
		},
		setProgress(fraction) {
			if (typeof fraction !== 'number' || fraction < 0 || fraction > 1) {
				return;
			}
			const percent = floor(fraction * 100);
			if (percent > progress && percent <= 100) {
				progress = percent;
				send({ kind: 'progress', fraction });
			}
		},
		warn(message) {
			if (++warnings <= 100) {
				send({ kind: 'warning', message: text(message) });
			}
		},
	};
	try {
		const url = URL.createObjectURL(new Blob([bundle, '\n//# sourceURL=parser.js'], { type: 'text/javascript' }));
		/** @type {unknown} */
		const module = await import(url);
		if (!isParserModule(module)) {
			throw new TypeError('Export a default parser with a parse function.');
		}
		const parser = module.default;
		URL.revokeObjectURL(url);

		if (parser.detect && parser.detectPrefix) {
			throw new Error('Choose either detect or detectPrefix.');
		}
		/** @param {MessageEvent<ParserCommand>} event */
		const handle = async ({ data }) => {
			try {
				switch (data.kind) {
					case 'detect': {
						const match = parser.detect
							? await parser.detect(data.file)
							: parser.detectPrefix
								? await parser.detectPrefix.test(data.prefix)
								: true;
						if (typeof match !== 'boolean') {
							throw new TypeError('Invalid detection result.');
						}
						send({ kind: 'match', match });
						break;
					}
					case 'parse':
						if (data.stream && parser.parseStream) {
							await parser.parseStream(data.stream, writer);
						} else {
							await parser.parse(data.file, writer);
						}
						send(
							bounded({
								kind: 'index',
								names: columns.map((column) => {
									const name = column?.name;
									if (typeof name !== 'string' || name.length > 4096) {
										throw new Error('Invalid entry name.');
									}
									return name;
								}),
							}),
						);
						break;
					case 'read': {
						const column = columns[data.index];
						if (!column) {
							throw new Error('Unknown column.');
						}
						if (!pending) {
							const { name, type, metadata, timestamps, timestampUnit, ends } = column;
							let values;
							try {
								values = column.read ? await column.read() : column.values;
							} catch (error) {
								const { message } = failure(error);
								send({ kind: 'unreadable', message: text(`${text(name)}: ${message}`) });
								columns[data.index] = undefined;
								break;
							}
							if (values !== null && typeof values === 'object' && 'codes' in values && 'dictionary' in values) {
								values = { codes: values.codes, dictionary: values.dictionary };
							}
							const key = clocks.get(timestamps);
							const clock = key ?? nextClock++;
							const batch = {
								name,
								type,
								metadata,
								timestamps: key === undefined ? timestamps : undefined,
								timestampUnit,
								ends,
								values,
							};
							pending = { clock, batch, chunks: parts(batch) };
							if (key === undefined) {
								clocks.set(timestamps, clock);
							}
						}
						const part = pending.chunks.next();
						if (part.done !== true) {
							send(bounded(part.value));
							break;
						}
						send(bounded({ kind: 'column', clock: pending.clock, batch: pending.batch }));
						pending = undefined;
						columns[data.index] = undefined;
						break;
					}
				}
			} catch (error) {
				fail(error);
			}
		};
		/** @param {MessageEvent<ParserCommand>} event */
		const receive = (event) => {
			void handle(event);
		};
		listen('message', receive);
		start();
		const prefix = parser.detect ? null : parser.detectPrefix ? parser.detectPrefix.bytes : 0;
		if (
			parser.detectPrefix &&
			(typeof prefix !== 'number' || !Number.isSafeInteger(prefix) || prefix < 1 || prefix > 1024 * 1024)
		) {
			throw new Error('Invalid parser detection request.');
		}
		send(
			{
				kind: 'ready',
				diagnostics: port2,
				prefix,
				stream: typeof parser.parseStream === 'function',
			},
			[port2],
		);
	} catch (error) {
		fail(error);
	}
}
/** @param {MessageEvent<{bundle:Uint8Array<ArrayBuffer>,port:MessagePort}>} event */
function initialize(event) {
	void startParser(event);
}
self.addEventListener('message', initialize, { once: true });
