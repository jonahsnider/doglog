// Runs entirely inside the opaque iframe. The port belongs to this document,
// so a later navigation can't receive the package.
const channel = new MessageChannel();
window.addEventListener('load', () => parent.postMessage(token, '*', [channel.port2]), { once: true });
/** @typedef {{ files: Record<string, Uint8Array<ArrayBuffer>>, types: Record<string,string>, entry:string, shim:string }} Package */
/** @param {MessageEvent<Package>} event */
function render(event) {
	const { files, types, entry, shim } = event.data;
	channel.port1.close();
	const root = 'https://extension.invalid/';
	const page = new URL(entry, root);
	const decoder = new TextDecoder();
	const html = new DOMParser().parseFromString(decoder.decode(files[entry.replace(/^\.\//u, '')]), 'text/html');
	const base = html.querySelector('base') ?? html.createElement('base');
	base.href = new URL(base.getAttribute('href') ?? '', page).href;
	html.head.prepend(base);

	/** @type {Map<string,string>} */
	const blobs = new Map();
	/** @param {URL} url */
	function pathFor(url) {
		if (url.origin !== page.origin) {
			return undefined;
		}
		return decodeURIComponent(url.pathname.slice(1));
	}
	/** @param {string} value */
	function asset(value, from = base.href) {
		if (value === '' || value.startsWith('#')) {
			return value;
		}
		const url = new URL(value, from);
		const path = pathFor(url);
		if (path === undefined || !Object.hasOwn(files, path)) {
			return value;
		}
		if (!blobs.has(path)) {
			// Break cycles between stylesheets. The browser releases these URLs on unload.
			blobs.set(path, '');
			const data = types[path] === 'text/css' ? css(decoder.decode(files[path]), url.href) : files[path];
			blobs.set(path, URL.createObjectURL(new Blob([data], { type: types[path] })));
		}
		return blobs.get(path) + url.hash;
	}
	/** @param {string} source */
	function css(source, from = base.href) {
		return source.replaceAll(
			/(url\(\s*|@import\s+)(["']?)([^"')]+)\2/giu,
			/** @type {(...args: string[]) => string} */
			((_, prefix, quote, value) => prefix + quote + asset(value.trim(), from) + quote),
		);
	}

	for (const script of html.querySelectorAll('script[type="module"],script[type="importmap"]')) {
		script.setAttribute('type', `${script.getAttribute('type')}-shim`);
		if (script.hasAttribute('src')) {
			script.setAttribute('src', new URL(script.getAttribute('src') ?? '', base.href).href);
		}
	}
	for (const link of html.querySelectorAll('link[rel="modulepreload"]')) {
		link.remove();
	}
	for (const node of html.querySelectorAll('[src],link[href],[poster],image[href]')) {
		if (node.getAttribute('type') === 'module-shim') {
			continue;
		}
		for (const name of ['src', 'href', 'poster']) {
			if (node.hasAttribute(name)) {
				node.setAttribute(name, asset(node.getAttribute(name) ?? ''));
			}
		}
	}
	for (const style of html.querySelectorAll('style')) {
		style.textContent = css(style.textContent);
	}
	for (const node of html.querySelectorAll('[style]')) {
		node.setAttribute('style', css(node.getAttribute('style') ?? ''));
	}

	document.open();
	const fetchRemote = window.fetch;
	window.fetch = (input, options) => {
		const url = new URL(input instanceof Request ? input.url : input, base.href);
		const path = pathFor(url);
		if (path === undefined) {
			return fetchRemote(input, options);
		}
		if (!Object.hasOwn(files, path)) {
			return Promise.resolve(new Response(null, { status: 404 }));
		}
		const response = new Response(files[path], {
			headers: { 'Content-Type': types[path] ?? 'application/octet-stream' },
		});
		// The module loader resolves child imports against the response URL.
		return Promise.resolve(Object.defineProperty(response, 'url', { value: url.href }));
	};
	window.esmsInitOptions = { shimMode: true, fetch: window.fetch };

	// Bundlers insert links for lazy CSS chunks and assign imported asset URLs
	// through DOM properties. Frameworks also use setAttribute for images.
	/** @type {[object, string][]} */
	const properties = [
		[HTMLLinkElement.prototype, 'href'],
		[HTMLImageElement.prototype, 'src'],
		[HTMLMediaElement.prototype, 'src'],
		[HTMLSourceElement.prototype, 'src'],
	];
	for (const [prototype, name] of properties) {
		const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
		// oxlint-disable-next-line typescript/unbound-method -- Called with the original receiver below.
		const original = descriptor.set;
		descriptor.set = function (value) {
			original.call(this, asset(String(value)));
		};
		Object.defineProperty(prototype, name, descriptor);
	}
	// oxlint-disable-next-line typescript/unbound-method -- Called with the original receiver below.
	const setAttribute = Element.prototype.setAttribute;
	Element.prototype.setAttribute = function (name, value) {
		const local = name === 'src' || (name === 'href' && this instanceof HTMLLinkElement);
		setAttribute.call(this, name, local ? asset(value) : value);
	};

	const loader = html.createElement('script');
	loader.textContent = shim;
	base.after(loader);
	// Only the opaque sandbox parses package HTML. Its document parser preserves script order and load events.
	/* oxlint-disable typescript/no-deprecated */
	// react-doctor-disable-next-line react-doctor/no-document-write -- This is the sandbox's own document, never Studio's.
	document.write(`<!doctype html>${html.documentElement.outerHTML}`);
	/* oxlint-enable typescript/no-deprecated */
	document.close();
}
channel.port1.addEventListener('message', render);
channel.port1.start();
