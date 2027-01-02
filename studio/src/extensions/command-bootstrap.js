/** @typedef {import('../../../packages/extension-sdk/src/command').ExtensionCommand} ExtensionCommand */
/** @typedef {import('../../../packages/extension-sdk/src/command').CommandContext} Context */

/** @param {unknown} value
 * @returns {value is {default: ExtensionCommand}}
 */
function isCommand(value) {
	if (value === null || typeof value !== 'object' || !('default' in value)) {
		return false;
	}
	const command = value.default;
	return command !== null && typeof command === 'object' && 'run' in command && typeof command.run === 'function';
}

/** @param {MessageEvent<{bundle:Uint8Array<ArrayBuffer>,port:MessagePort}>} event */
function initializeCommand({ data: { bundle, port } }) {
	const send = port.postMessage.bind(port);
	/** @param {import('../../../packages/extension-sdk/src/storage').StorageRequest} request
	 * @returns {Promise<import('../../../packages/extension-sdk/src/storage').Json|undefined>}
	 */
	function storage(request) {
		const { port1, port2 } = new MessageChannel();
		return new Promise((resolve, reject) => {
			/** @param {MessageEvent<import('../../../packages/extension-sdk/src/storage').StorageReply>} event */
			const receive = ({ data }) => {
				port1.close();
				if ('error' in data) {
					reject(new Error(data.error));
				} else {
					resolve(data.value);
				}
			};
			port1.addEventListener('message', receive, { once: true });
			port1.start();
			send({ kind: 'storage', request, reply: port2 }, [port2]);
		});
	}
	/** @param {import('../../../packages/extension-sdk/src/intents').CommandsRequest} request
	 * @returns {Promise<any>}
	 */
	function commands(request) {
		const { port1, port2 } = new MessageChannel();
		return new Promise((resolve, reject) => {
			/** @param {MessageEvent<import('../../../packages/extension-sdk/src/intents').CommandsReply>} event */
			const receive = ({ data }) => {
				port1.close();
				if ('error' in data) {
					const details = data.commands && { name: 'AmbiguousIntentError', commands: data.commands };
					reject(Object.assign(new Error(data.error), details));
				} else {
					resolve(data.value);
				}
			};
			port1.addEventListener('message', receive, { once: true });
			port1.start();
			send({ kind: 'commands', request, reply: port2 }, [port2]);
		});
	}
	/** @param {import('../../../packages/extension-sdk/src/intents').CommandsRequest} request
	 * @returns {Promise<boolean>}
	 */
	async function matches(request) {
		/** @type {unknown} */
		const found = await commands(request);
		return Array.isArray(found) && found.length > 0;
	}
	/** @type {Context['intents']['run']} */
	const runIntent = (intent, ref, options) => commands({ action: 'intent', intent, resource: ref, ...options });
	/** @param {import('../../../packages/extension-sdk/src/resources').ResourceRequest} request
	 * @returns {Promise<string|undefined>}
	 */
	function resource(request) {
		const { port1, port2 } = new MessageChannel();
		return new Promise((resolve, reject) => {
			/** @param {MessageEvent<import('../../../packages/extension-sdk/src/resources').ResourceReply>} event */
			const receive = ({ data }) => {
				if ('opening' in data) {
					return;
				}
				port1.close();
				if ('error' in data) {
					reject(new Error(data.error));
				} else {
					resolve(data.value);
				}
			};
			port1.addEventListener('message', receive);
			port1.start();
			send({ kind: 'resource', request, reply: port2 }, [port2]);
		});
	}
	/** @param {MessageEvent<Pick<Context,'entries'|'sources'|'timeline'|'trigger'>>} event */
	async function invoke({ data }) {
		const url = URL.createObjectURL(new Blob([bundle], { type: 'text/javascript' }));
		try {
			/** @type {unknown} */
			const module = await import(url);
			if (!isCommand(module)) {
				throw new TypeError('Export a default command with a run function.');
			}
			const result = await module.default.run({
				...data,
				storage: {
					get: (key) => storage({ action: 'get', key }),
					async set(key, value) {
						await storage({ action: 'set', key, value });
					},
					async delete(key) {
						await storage({ action: 'delete', key });
					},
				},
				resources: {
					async open(ref, options) {
						await resource({ action: 'open', ref, ...options });
					},
					async link(ref, options) {
						const link = await resource({ action: 'link', ref, ...options });
						return link ?? '';
					},
					shareLink: (ref, options) => resource({ action: 'share', ref, ...options }),
				},
				startSimulator: () => commands({ action: 'startSimulator' }),
				watchSimulator: (target = {}) => commands({ action: 'watchSimulator', target }),
				commands: {
					list: () => commands({ action: 'list' }),
					variations: (id, args) => commands({ action: 'variations', id, args }),
					run: (id, args, options) => commands({ action: 'run', id, args, variationId: options?.variationId }),
				},
				intents: {
					open: (ref, options) => runIntent('open', ref, options),
					canOpen: (ref) => matches({ action: 'match', intent: 'open', resource: ref }),
					visualize: (ref, options) => runIntent('visualize', ref, options),
					canVisualize: (ref, options) =>
						matches({ action: 'match', intent: 'visualize', resource: ref, widget: options?.widget }),
					export: (ref, options) => runIntent('export', ref, options),
					canExport: (ref) => matches({ action: 'match', intent: 'export', resource: ref }),
					run: runIntent,
					variations: (intent, ref, options) =>
						commands({ action: 'intentVariations', intent, resource: ref, ...options }),
					canRun: (intent, ref) => matches({ action: 'match', intent, resource: ref }),
					commands: (intent, ref) => commands({ action: 'match', intent, resource: ref }),
				},
				seek(time) {
					send({ kind: 'seek', time });
				},
				notify(message, options) {
					send({ kind: 'notify', message, action: options?.action });
				},
				openPage(target) {
					send({ kind: 'openPage', target });
				},
				dashboard(request) {
					const { port1, port2 } = new MessageChannel();
					return new Promise((resolve, reject) => {
						/** @param {MessageEvent<import('../../../packages/extension-sdk/src/dashboard').DashboardReply>} event */
						const receive = (event) => {
							port1.close();
							if ('error' in event.data) {
								reject(new Error(event.data.error));
							} else {
								resolve(event.data.dashboard);
							}
						};
						port1.addEventListener('message', receive, { once: true });
						port1.start();
						send({ kind: 'dashboard', request, reply: port2 }, [port2]);
					});
				},
				samples(entry) {
					const { port1, port2 } = new MessageChannel();
					return new Promise((resolve) => {
						/** @param {MessageEvent<import('../../../packages/extension-sdk/src/protocol').Columns<unknown>>} event */
						const receive = (event) => {
							port1.close();
							resolve(event.data);
						};
						port1.addEventListener('message', receive, { once: true });
						port1.start();
						send({ kind: 'samples', id: entry.id, reply: port2 }, [port2]);
					});
				},
			});
			send({ kind: 'result', value: result ?? null });
		} catch (error) {
			send({ kind: 'error', message: String(error).slice(0, 4096) });
		} finally {
			URL.revokeObjectURL(url);
		}
	}
	/** @param {MessageEvent<Pick<Context,'entries'|'sources'|'timeline'|'trigger'>>} event */
	const receive = (event) => {
		void invoke(event);
	};
	port.addEventListener('message', receive, { once: true });
	port.start();
}
self.addEventListener('message', initializeCommand, { once: true });
