// Runs real command bundles and the real bootstrap, in Node workers in place of the browser's sandboxed ones
import { type MessagePort as NodePort, Worker } from 'node:worker_threads';
import type * as idb from 'idb-keyval';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeAll, expect, test, vi } from 'vite-plus/test';
import { createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import type { CommandCaller } from '@/commands/registry';
import { createDashboard, deleteDashboard } from '@/dashboards/dashboards';
import { setAppRouter } from '@/lib/app-router';
import { requestCommands } from './command-requests';
import { installExtension, setExtensionsDisabled } from './manager';

const workers = vi.hoisted(() => {
	let waiting: { count: number; resolve: () => void } | undefined;
	return {
		started: 0,
		exits: [] as Promise<void>[],
		add(exit: Promise<void>) {
			this.started++;
			this.exits.push(exit);
			if (waiting?.count === this.started) {
				waiting.resolve();
			}
		},
		/** Waits for this many workers since the last `stopped()` */
		starts(count: number) {
			return new Promise<void>((resolve) => {
				waiting = { count, resolve };
			});
		},
		/** Waits for every worker to stop, and returns how many there were */
		async stopped() {
			const { started } = this;
			await Promise.all(this.exits);
			this.started = 0;
			this.exits = [];
			return started;
		},
	};
});

// oxlint-disable landmines/no-test-doubles -- No page, IndexedDB, animation frames or sandboxed iframes in the Node test environment.
vi.hoisted(() => {
	vi.stubGlobal('location', { origin: 'https://studio.test', pathname: '/' });
	vi.stubGlobal('requestAnimationFrame', () => 0);
});
vi.mock('idb-keyval', async (importOriginal) => ({
	...(await importOriginal<typeof idb>()),
	set: () => Promise.resolve(),
}));
vi.mock('./parser-sandbox', async () => {
	const { default: bootstrap } = await import('./command-bootstrap.js?raw');
	// Node can't import blob URLs, and its workers get messages from a port
	const shim = `
		import { parentPort } from 'node:worker_threads';
		globalThis.self = globalThis;
		self.addEventListener = (_, listener) => parentPort.once('message', (data) => listener({ data }));
		globalThis.Blob = class { constructor([bytes]) { this.bytes = bytes; } };
		URL.createObjectURL = ({ bytes }) => 'data:text/javascript;base64,' + Buffer.from(bytes).toString('base64');
		URL.revokeObjectURL = () => {};
	`;
	return {
		startCommandSandbox(bundle: Uint8Array, signal: AbortSignal) {
			signal.throwIfAborted();
			const worker = new Worker(new URL(`data:text/javascript,${encodeURIComponent(shim + bootstrap)}`));
			workers.add(
				new Promise((resolve) => {
					worker.once('exit', () => {
						resolve();
					});
				}),
			);
			const terminate = () => {
				void worker.terminate();
			};
			signal.addEventListener('abort', terminate, { once: true });
			const { port1, port2 } = new MessageChannel();
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Node's global ports are the ones its workers take
			worker.postMessage({ bundle, port: port2 }, [port2 as unknown as NodePort]);
			return Promise.resolve(port1);
		},
	};
});
// oxlint-enable landmines/no-test-doubles

await Promise.all([
	import('./parser-sandbox'),
	import('./bridge'),
	import('./dashboard'),
	import('./open-page'),
	import('./resource-links'),
]);

function install(
	id: string,
	commands: Record<string, { run: string; intents?: object[]; variations?: string | object[] }>,
) {
	const names = Object.keys(commands);
	const manifest = {
		id,
		name: id,
		version: '1.0.0',
		studioVersion: '2026.7.0',
		commands: names.map((name) => ({
			id: name,
			name,
			entrypoint: `${name}.js`,
			contexts: [],
			public: true,
			intents: commands[name]!.intents,
			variations: commands[name]!.variations,
		})),
	};
	const files = names.map((name): [string, Uint8Array] => [
		`${name}.js`,
		strToU8(`export default { async run(context) { ${commands[name]!.run} } }`),
	]);
	return installExtension(
		zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), ...Object.fromEntries(files) }),
		true,
	);
}

const intents = [{ intent: 'b/work', resource: 'dashboard' }];
beforeAll(async () => {
	await install('a', {
		// Runs the commands in its arguments in turn, each with the rest as its arguments
		next: {
			run: `
				const [id, ...rest] = context.trigger.args;
				return id === undefined ? 'end' : ['a', await context.commands.run(id, rest)];
			`,
		},
		choose: {
			run: `const [choice]=await context.commands.variations('b/select','blue');return context.commands.run('b/select','blue',{variationId:choice.id});`,
		},
		twice: {
			run: `return Promise.all([1, 2].map((value) => context.commands.run('b/echo', { value })));`,
		},
		intent: {
			run: `return context.intents.run('b/work', { type: 'dashboard', id: context.trigger.args });`,
		},
		detached: {
			run: `void context.commands.run('b/hang').catch(() => {}); await context.commands.run('b/echo');`,
		},
		resources: {
			run: `
				const attempt = (promise) => promise.then((value) => ({ value }), (error) => ({ error: error.message }));
				const { resources } = context;
				const [dashboard, missing] = context.trigger.args;
				return {
					link: await attempt(resources.link(dashboard)),
					open: await attempt(resources.open(dashboard).then(() => 'opened')),
					share: await attempt(resources.shareLink(dashboard).then((link) => link ?? 'none')),
					missing: await attempt(resources.open(missing)),
				};
			`,
		},
	});
	await install('b', {
		next: { run: `const [id, ...rest] = context.trigger.args; return ['b', await context.commands.run(id, rest)];` },
		select: { variations: 'choices.js', run: 'return [context.variationId,context.trigger];' },
		choices: { run: "return [{id:context.trigger.args,name:'Alliance'}];" },
		bad: { variations: 'write.js', run: 'return null;' },
		write: { run: "await context.storage.set('test',1);return [];" },
		echo: { run: 'return context.trigger;' },
		hang: { run: 'await new Promise((resolve) => setTimeout(resolve, 60000));' },
		back: { run: `return context.commands.run('a/intent', context.trigger.resource.id);`, intents },
		dashboard: { run: `return (await context.dashboard({ action: 'get' })).id;` },
	});
});

async function show(dashboardId?: string) {
	const rootRoute = createRootRoute();
	const router = createRouter({
		routeTree: rootRoute.addChildren([
			createRoute({ getParentRoute: () => rootRoute, path: '/' }),
			createRoute({ getParentRoute: () => rootRoute, path: '/dashboards/$dashboardId' }),
		]),
		history: createMemoryHistory({ initialEntries: [dashboardId === undefined ? '/' : `/dashboards/${dashboardId}`] }),
	});
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Has the routes these commands use
	setAppRouter(router as unknown as Parameters<typeof setAppRouter>[0]);
	await router.load();
}

afterEach(async () => {
	await workers.stopped();
});

const run = (id: string, args?: unknown, caller?: Partial<CommandCaller>) =>
	// Requests that fail before they run anything throw right away
	new Promise<unknown>((resolve) => {
		resolve(requestCommands({ action: 'run', id, args }, { extensionId: 'widget', ...caller }));
	});

test('a command runs other commands and gets their results, including the same one at once', async () => {
	expect(await run('a/next', ['b/next', 'a/twice'])).toEqual([
		'a',
		[
			'b',
			[
				{ type: 'command', args: { value: 1 } },
				{ type: 'command', args: { value: 2 } },
			],
		],
	]);
	// Separate calls of the same command aren't a loop
	expect(await Promise.all([run('a/next', []), run('a/next', [])])).toEqual(['end', 'end']);
});

test('a command cannot run itself again through any chain of IDs or intents', async () => {
	await expect(run('a/next', ['a/next'])).rejects.toThrow('a/next > a/next');
	expect(await workers.stopped()).toBe(1);
	await expect(run('a/next', ['b/next', 'a/next'])).rejects.toThrow('a/next > b/next > a/next');
	expect(await workers.stopped()).toBe(2);

	const { id } = createDashboard();
	await show(id);
	await expect(run('a/intent', id)).rejects.toThrow('a/intent > b/back > a/intent');
	expect(await workers.stopped()).toBe(2);
	deleteDashboard(id);
});

test('nested commands stay with the dashboard the first request came from', async ({ onTestFinished }) => {
	const { id } = createDashboard();
	onTestFinished(() => deleteDashboard(id));
	await show(id);
	expect(await run('a/next', ['b/dashboard'], { dashboardId: id })).toEqual(['a', id]);
	expect(await run('a/next', ['b/dashboard'])).toEqual(['a', id]);
	await expect(run('b/dashboard', null, { dashboardId: 'stale' })).rejects.toThrow('no longer visible');
	await expect(run('a/next', ['b/dashboard'], { dashboardId: 'stale' })).rejects.toThrow('no longer visible');
	await expect(run('a/next', ['b/next', 'a/twice'], { dashboardId: 'stale' })).resolves.toBeDefined();
});

test('commands stop with the one that ran them, when it is canceled, times out or finishes', async ({
	onTestFinished,
}) => {
	const controller = new AbortController();
	let started = workers.starts(2);
	const canceled = run('a/next', ['b/hang'], { signal: controller.signal });
	await started;
	controller.abort(new Error('Canceled.'));
	await expect(canceled).rejects.toThrow('Canceled.');
	expect(await workers.stopped()).toBe(2);
	await expect(run('b/echo', null, { signal: controller.signal })).rejects.toThrow('Canceled.');
	expect(await workers.stopped()).toBe(0);

	const limit = new AbortController();
	// oxlint-disable-next-line landmines/no-test-doubles -- Ends the outer command's 30 seconds early.
	const spy = vi.spyOn(AbortSignal, 'timeout').mockImplementationOnce(() => limit.signal);
	started = workers.starts(2);
	const slow = run('a/next', ['b/hang']);
	await started;
	spy.mockRestore();
	limit.abort(new Error('Timed out.'));
	await expect(slow).rejects.toThrow('Timed out.');
	expect(await workers.stopped()).toBe(2);

	await run('a/detached');
	expect(await workers.stopped()).toBe(3);

	started = workers.starts(2);
	const removed = run('b/next', ['b/hang']);
	await started;
	setExtensionsDisabled(true);
	onTestFinished(() => setExtensionsDisabled(false));
	await expect(removed).rejects.toThrow('no longer active');
	expect(await workers.stopped()).toBe(2);
});

test('a command opens and links to resources, and gets errors', async ({ onTestFinished }) => {
	const { id } = createDashboard();
	onTestFinished(() => deleteDashboard(id));
	await show(id);
	const dashboard = { type: 'dashboard', id };
	expect(await run('a/resources', [dashboard, { type: 'dashboard', id: 'missing' }])).toEqual({
		link: { value: `https://studio.test/resource?ref=${encodeURIComponent(JSON.stringify(dashboard))}` },
		open: { value: 'opened' },
		share: { value: 'none' },
		missing: { error: 'Sign in to Cloud to open this.' },
	});
});

test('dynamic choices use the original arguments and validate the selected ID before running', async () => {
	expect(await run('a/choose')).toEqual(['blue', { type: 'command', args: 'blue' }]);
	await expect(run('b/select', 'red')).rejects.toThrow('Choose a variation');
	await expect(
		requestCommands({ action: 'run', id: 'b/select', args: 'red', variationId: 'blue' }, { extensionId: 'a' }),
	).rejects.toThrow('unavailable');
	await expect(requestCommands({ action: 'variations', id: 'b/bad' }, { extensionId: 'a' })).rejects.toThrow(
		'only read',
	);
});
