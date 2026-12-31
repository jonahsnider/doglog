// Runs inside an extension's frame, which can't load Studio's files itself. Studio sends the ones the frame asks for over
// `port`, and this makes a module from each chunk.
//
// Studio's widgets read one timeline and one set of sources from module-level stores. A widget with its own time needs
// its own stores, so Studio's modules are evaluated again for each scope, while dependencies are shared by all of them.
/* oxlint-disable eslint/no-inline-comments -- JSDoc's types */
/** @import { RendererManifest } from './manifest' */
/** @import { RendererFile } from './protocol' */
/** @import { RobotSource, ScopeOptions } from '../../../../packages/extension-sdk/src/renderer' */
/** @typedef {typeof import('./app')} RendererApp */
/**
 * @typedef {{
 *   load: (name: string) => Promise<unknown>,
 *   asset: (name: string) => string,
 *   fetch: typeof fetch,
 *   Worker: typeof Worker,
 * }} ScopeLoader
 */

const assetScheme = 'doglog-asset:';
// Studio's chunks find their own scope's loader here
const scopesKey = Symbol.for('doglog:scopes');
// The page can start this again, ex. when its development server replaces the SDK
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only set below
const page = /** @type {{ [scopesKey]?: ScopeLoader[] }} */ (/** @type {unknown} */ (globalThis));
const scopes = (page[scopesKey] ??= []);

/** Hides these names from a chunk, so its files come from Studio. Imports are hoisted above it. */
const prelude = (/** @type {number} */ scope) =>
	`const __doglog=globalThis[Symbol.for("doglog:scopes")][${scope}],{fetch,Worker}=__doglog;`;

// Runs the script it's sent. Workers in a frame with an opaque origin can't load one from a blob in every browser.
const workerSource = `addEventListener('message',({data})=>(0,eval)(new TextDecoder().decode(data)),{once:true});`;

/**
 * @param {MessagePort} port
 * @param {RendererManifest} manifest
 */
function createRenderer(port, manifest) {
	/** @type {Map<string, Promise<ArrayBuffer>>} */
	const files = new Map();
	/** @type {Map<string, (file: RendererFile) => void>} */
	const waiting = new Map();
	/** @type {Map<string, Promise<string>>} */
	const sharedUrls = new Map();

	/** @param {string} name */
	function file(name) {
		let data = files.get(name);
		if (!data) {
			data = new Promise((resolve, reject) => {
				waiting.set(name, (reply) => {
					waiting.delete(name);
					if (reply.data) {
						resolve(reply.data);
					} else {
						// Asked for again next time, ex. once the device is back online
						files.delete(name);
						reject(new Error("Studio's widgets couldn't be downloaded. Check your internet connection."));
					}
				});
				port.postMessage({ type: 'file', name });
			});
			files.set(name, data);
		}
		return data;
	}

	/** @param {string} name */
	async function text(name) {
		const data = await file(name);
		// Kept by the module or stylesheet made from it
		files.delete(name);
		return new TextDecoder().decode(data);
	}

	/**
	 * @param {string | URL | Request} input
	 * @param {RequestInit} [options]
	 */
	async function fetchAsset(input, options) {
		const url = input instanceof Request ? input.url : String(input);
		if (!url.startsWith(assetScheme)) {
			return fetch(input, options);
		}
		const name = url.slice(assetScheme.length);
		const type = name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.svg') ? 'image/svg+xml' : '';
		return new Response(await file(name), { headers: type === '' ? {} : { 'Content-Type': type } });
	}

	/**
	 * @param {string | URL} url
	 * @param {WorkerOptions} [options]
	 */
	function createWorker(url, options) {
		if (!String(url).startsWith(assetScheme)) {
			return new Worker(url, options);
		}
		const source = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
		// Chromium can't load a module worker from a blob in a frame with an opaque origin
		const worker = new Worker(source);
		URL.revokeObjectURL(source);
		const post = worker.postMessage.bind(worker);
		/** @type {unknown[][]} */
		const early = [];
		worker.postMessage = (/** @type {unknown[]} */ ...message) => void early.push(message);
		void startWorker();
		return worker;

		async function startWorker() {
			try {
				post(await file(String(url).slice(assetScheme.length)));
				worker.postMessage = post;
				for (const message of early) {
					Reflect.apply(post, undefined, message);
				}
			} catch (error) {
				worker.dispatchEvent(new ErrorEvent('error', { message: String(error) }));
			}
		}
	}

	/** @param {RendererManifest['fonts'][number]} font */
	async function loadFont({ file: name, family, weight }) {
		try {
			document.fonts.add(new FontFace(family, await file(name), { weight, display: 'swap' }));
		} catch {
			// The system's font stays
		}
	}

	/** @type {Promise<CSSStyleSheet> | undefined} */
	let styles;
	/** Every widget's shadow root uses the one stylesheet. The document only gets fonts and property definitions. */
	function loadStyles() {
		styles ??= (async () => {
			try {
				const sheet = new CSSStyleSheet();
				sheet.replaceSync(await text(manifest.css));
				const properties = new CSSStyleSheet();
				properties.replaceSync(manifest.properties);
				document.adoptedStyleSheets.push(properties);
				for (const font of manifest.fonts) {
					void loadFont(font);
				}
				return sheet;
			} catch (error) {
				// Asked for again by the next widget
				styles = undefined;
				throw error;
			}
		})();
		return styles;
	}

	/** @returns {Promise<RendererApp>} */
	function loadScope() {
		const id = scopes.length;
		/** @type {Map<string, Promise<string>>} */
		const ownUrls = new Map();
		/**
		 * @param {string} name
		 * @returns {Promise<string>}
		 */
		function moduleUrl(name) {
			const chunk = manifest.chunks[name];
			const urls = chunk.shared ? sharedUrls : ownUrls;
			let url = urls.get(name);
			if (!url) {
				url = Promise.all([text(name), ...chunk.imports.map(moduleUrl)]).then(([source, ...imported]) => {
					let code = source;
					for (const [index, dependency] of chunk.imports.entries()) {
						code = code.replaceAll(`doglog-chunk:${dependency}`, imported[index] ?? '');
					}
					// react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- Later imports reuse this URL until the iframe unloads and the browser revokes it.
					return URL.createObjectURL(new Blob([prelude(id), code], { type: 'text/javascript' }));
				});
				url.catch(() => urls.delete(name));
				urls.set(name, url);
			}
			return url;
		}
		/** @type {ScopeLoader} */
		const scope = {
			load: async (name) => {
				/** @type {unknown} */
				// react-doctor-disable-next-line react-doctor/no-dynamic-import-path -- The sandbox loads modules from Studio's manifest at runtime.
				const module = await import(await moduleUrl(name));
				return module;
			},
			asset: (name) => assetScheme + name,
			fetch: fetchAsset,
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Constructing it returns the worker made here
			Worker: /** @type {typeof Worker} */ (/** @type {unknown} */ (createWorker)),
		};
		scopes.push(scope);
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The manifest's entry is that module
		return /** @type {Promise<RendererApp>} */ (scope.load(manifest.entry));
	}

	// Browsers can't unload modules, so ones from a disposed scope are used again instead of evaluating more
	/** @type {RendererApp[]} */
	const idle = [];

	port.addEventListener('message', (/** @type {MessageEvent<RendererFile>} */ { data }) => {
		waiting.get(data.name)?.(data);
	});
	port.start();
	return {
		/** @param {ScopeOptions & { robots: RobotSource }} options */
		async createScope(options) {
			const { port1, port2 } = new MessageChannel();
			// Before the modules, so none are loaded and lost if the styles fail. They download together.
			if (idle.length === 0) {
				void file(manifest.entry).catch(() => {});
			}
			const styleSheet = await loadStyles();
			const app = idle.pop() ?? (await loadScope());
			// Studio starts sending data once the scope can receive it
			const scope = app.createScope(port1, styleSheet, options);
			let disposed = false;
			port.postMessage({ type: 'scope', port: port2 }, [port2]);
			return {
				...scope,
				dispose() {
					if (!disposed) {
						disposed = true;
						scope.dispose();
						idle.push(app);
					}
				},
			};
		},
	};
}

window.dispatchEvent(new CustomEvent('doglog:renderer', { detail: createRenderer }));
