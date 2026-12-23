// Run pnpm test:parser-sandbox for Chrome or add --webkit for Playwright WebKit.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, webkit, type Worker } from 'playwright-core';
import { build } from 'vite';

const output = await build({
	configFile: false,
	resolve: { alias: { '@': resolve('src') } },
	define: { STUDIO_SYSTEMCORE: 'false', STUDIO_EMBED: 'false' },
	build: {
		write: false,
		lib: { entry: 'src/extensions/parser-sandbox.ts', name: 'sandbox', formats: ['iife'] },
	},
});
assert.ok(Array.isArray(output));
const script = output[0]!.output[0].code;

const useWebkit = process.argv.includes('--webkit');
const browser = useWebkit
	? await webkit.launch({ executablePath: process.env['WEBKIT_EXECUTABLE_PATH'] })
	: await chromium.launch({ channel: 'chrome' });
try {
	const page = await browser.newPage();

	const requests: string[] = [];
	await page.route('https://studio.test/**', async (route) => {
		requests.push(route.request().url());
		await route.fulfill({ contentType: 'text/html', body: '<!doctype html><body>' });
	});
	await page.goto('https://studio.test/');
	await page.addScriptTag({ content: script });
	await assert.rejects(
		page.evaluate(`(async () => {
			const controller = new AbortController();
			const startup = sandbox.startParserSandbox(new Uint8Array(), controller.signal);
			controller.abort(new Error('Canceled during startup'));
			return startup;
		})()`),
		/Canceled during startup/u,
	);
	assert.equal(await page.locator('iframe').count(), 0);
	// A browser can start a second worker for blob imports. Both must terminate on cancellation.
	const closed: Promise<unknown>[] = [];
	const track = (worker: Worker) => {
		closed.push(worker.waitForEvent('close', { timeout: 10000 }));
	};
	page.on('worker', track);
	const result = await page.evaluate(`(async () => {
		const messages = [];
		window.addEventListener('message', e => { if (e.data === 'spoof') messages.push(e.data); });
		const controller = new AbortController();
		const source = new TextEncoder().encode(\`
			export default { async parse(file, writer) {
				self.postMessage('spoof');
				const operations = [
					() => fetch('https://studio.test/private'),
					() => import('https://studio.test/code.js'),
					() => indexedDB.open('test'),
					() => caches.open('test'),
					() => Object.getOwnPropertyDescriptor(WorkerGlobalScope.prototype, 'caches').get.call(self),
					() => new Worker('data:text/javascript,'),
					() => new SharedWorker('data:text/javascript,'),
					() => navigator.storage.getDirectory(),
				];
				const results = await Promise.allSettled(operations.map(async run => run()));
				await WebAssembly.compile(new Uint8Array([0,97,115,109,1,0,0,0]));
				writer.warn(JSON.stringify([self.origin, ...results.map(r => r.status)]));
				while(true) {}
			}}
		\`);
		const port = await sandbox.startParserSandbox(source, controller.signal);
		const report = await new Promise((resolve, reject) => {
			const timeout = setTimeout(() => reject(new Error('No parser response')), 5000);
			port.onmessage = ({data}) => {
				if (data.kind === 'ready') port.postMessage({kind: 'parse', file: new File([], 'test.log')});
				if (data.kind === 'error') reject(new Error(data.message));
				if (data.kind === 'warning') {
					clearTimeout(timeout);
					resolve(JSON.parse(data.message));
				}
			};
		});
		controller.abort();
		return {report, messages, frames: window.frames.length};
	})()`);
	page.off('worker', track);
	assert.ok(closed.length > 0);
	await Promise.all(closed);
	assert.deepEqual(result, {
		report: ['null', ...Array.from({ length: 8 }, () => 'rejected')],
		messages: [],
		frames: 0,
	});
	const transport = await page.evaluate<{
		parts: unknown;
		clocks: unknown;
		bytes: number;
		warnings: number;
		maxWarning: number;
		logs: number;
		maxLog: number;
		first: unknown;
		stack: string;
	}>(`(async () => {
		const controller = new AbortController();
		const source = new TextEncoder().encode(\`
			console.info('loading parser');
			function brokenColumn() { throw new Error('damaged'); }
			export default {parse(file, writer) {
				const long = 'w'.repeat(10000);
				for(let i = 0; i < 500; i++) {
					console.warn(long);
					writer.warn(long);
				}
				const timestamps = new Float64Array(65537);
				const values = new Float32Array(65537);
				values[65536] = 7;
				writer.registerColumn({name:'X',type:'double',timestamps,read:()=>values});
				writer.registerColumn({name:'Y',type:'double',timestamps,read:()=>values});
				writer.registerColumn({name:'Z',type:'double',timestamps:timestamps.subarray(0,1),read:()=>values.subarray(0,1)});
				writer.registerColumn({name:'Broken',type:'double',timestamps,read:brokenColumn});
			}}
		\`);
		const port = await sandbox.startParserSandbox(source, controller.signal);
		const logs = [], parts = [], clocks = [], warnings = [];
		let bytes = 0;
		try {
			await new Promise((resolve,reject)=>{
				let index = 0;
				const timeout = setTimeout(()=>reject(new Error('No parser output')),5000);
				function done(){
					if(index===4 && logs.some(log=>log.level==='error')) {
						clearTimeout(timeout);
						resolve();
					}
				}
				port.onmessage = ({data})=>{
					switch(data.kind){
						case 'ready':
							data.diagnostics.onmessage = ({data})=>{logs.push(data);done();};
							port.postMessage({kind:'parse',file:new File([],'test.log')});
							return;
						case 'error': reject(new Error(data.message));return;
						case 'warning': warnings.push(data.message.length);return;
						case 'part': parts.push([index,data.field,data.values.length,data.values.at(-1)]);break;
						case 'column':
							clocks.push(data.clock);
							if(index===2) bytes=data.batch.values.buffer.byteLength;
							index++;
							break;
						case 'unreadable': index++;done();return;
					}
					port.postMessage({kind:'read',index});
				};
			});
			return {parts,clocks,bytes,warnings:warnings.length,maxWarning:Math.max(...warnings),logs:logs.length,first:logs[0],stack:logs.at(-1).message,maxLog:Math.max(...logs.map(log=>log.message.length))};
		} finally {controller.abort();}
	})()`);
	assert.deepEqual(transport.parts, [
		[0, 'timestamps', 65536, 0],
		[0, 'timestamps', 1, 0],
		[0, 'values', 65536, 0],
		[0, 'values', 1, 7],
		[1, 'values', 65536, 0],
		[1, 'values', 1, 7],
	]);
	assert.deepEqual(transport.clocks, [0, 0, 1]);
	assert.equal(transport.bytes, 4);
	assert.equal(transport.warnings, 100);
	assert.equal(transport.maxWarning, 4096);
	assert.equal(transport.logs, 101);
	assert.equal(transport.maxLog, 4096);
	assert.deepEqual(transport.first, { level: 'info', message: 'loading parser' });
	assert.match(transport.stack, /brokenColumn.*(?:parser\.js|blob:null\/)/u);

	for (const body of [
		"writer.registerStruct('X','a'.repeat(65536))",
		"writer.setRecordingDetails({event:'a'.repeat(4096)})",
		"writer.registerColumn({name:'a'.repeat(4097)})",
		"for(let i=0;i<65537;i++) writer.registerColumn({name:'X'})",
		'for(let i=0;i<101;i++) writer.setRecordingDetails({})',
		"for(let i=0;i<257;i++) writer.registerStruct('X','int x;')",
	]) {
		// oxlint-disable-next-line no-await-in-loop -- Run one isolated worker at a time.
		const error = await page.evaluate<string>(`(async () => {
			const controller = new AbortController();
			const source = new TextEncoder().encode("export default {parse(file,writer){${body}}}");
			const port = await sandbox.startParserSandbox(source, controller.signal);
			try {
				return await new Promise((resolve,reject)=>{
					const timeout = setTimeout(()=>reject(new Error('No parser response')),5000);
					port.onmessage=({data})=>{
						if(data.kind==='ready') port.postMessage({kind:'parse',file:new File([],'test.log')});
						if(data.kind==='error'||data.kind==='index'){
							clearTimeout(timeout);
							resolve(data.message);
						}
					};
				});
			} finally {controller.abort();}
		})()`);
		assert.match(error, /limit|Invalid entry name|Too many/u);
	}
	assert.deepEqual(requests, ['https://studio.test/']);
	await page.addScriptTag({
		content: `const policy = document.createElement('meta');
	policy.httpEquiv = 'Content-Security-Policy';
	policy.content = "worker-src 'none'";
	document.head.append(policy);`,
	});
	await assert.rejects(
		page.evaluate('sandbox.startParserSandbox(new Uint8Array(), new AbortController().signal)'),
		/could not start/u,
	);
	assert.equal(await page.locator('iframe').count(), 0);
} finally {
	await browser.close();
}
