import type { Browser, Page } from 'playwright-core';
import { type ChromeTarget, newChromeContext, waitForChromeReady } from './chrome-startup.ts';

const timeout = 60_000;
/** How long to let a page finish its follow-up work, ex. idle callbacks, before the next click */
const settleMs = 700;

type AgentWindow = typeof globalThis & {
	__doglogAgent: (name: string, input: object) => Promise<unknown>;
	__doglogNavigation?: Promise<number>;
};
type Listed = { name: string; type: string; kind: string };

/** Studio offers its agent commands with WebMCP. This stands in for the browser's agent, so the benchmark can call them. */
function installAgent() {
	const tools = new Map<string, { execute: (input: object) => Promise<unknown> }>();
	Object.defineProperty(document, 'modelContext', {
		value: {
			registerTool: async (tool: { name: string; execute: (input: object) => Promise<unknown> }) => {
				tools.set(tool.name, tool);
			},
		},
	});
	(globalThis as AgentWindow).__doglogAgent = async (name, input) => {
		const tool = tools.get(name);
		if (!tool) throw new Error(`Studio has no ${name} command.`);
		return tool.execute(input);
	};
}

function agent<T>(page: Page, name: string, input: object) {
	return page.evaluate(({ name, input }) => (globalThis as AgentWindow).__doglogAgent(name, input), {
		name,
		input,
	}) as Promise<T>;
}

const pane = (widget: object) => ({ kind: 'pane', widget });
const column = (...children: object[]) => ({ kind: 'split', direction: 'column', children });
const bind = (names: string[]) => names.map((entry) => ({ entry }));

/** Twelve panes of every common widget, like a match review dashboard */
function complexLayout(entries: Listed[]) {
	const of = (kind: string, type = /./u) =>
		entries.filter((entry) => entry.kind === kind && type.test(entry.type)).map(({ name }) => name);
	const numbers = of('number');
	const strings = of('string');
	const poses = of('struct', /Pose2d/u);
	const pose3ds = of('struct', /Pose3d/u);
	const modules = of('struct[]', /SwerveModuleState/u);
	return {
		kind: 'split',
		direction: 'row',
		children: [
			column(
				pane({ type: 'graph', bindings: bind(numbers.slice(0, 6)) }),
				pane({ type: 'graph', bindings: bind(numbers.slice(6, 12)) }),
				pane({ type: 'histogram', bindings: bind(numbers.slice(12, 14)) }),
			),
			column(
				pane({ type: 'field', bindings: bind(poses.slice(0, 5)) }),
				pane({ type: 'swerve', bindings: bind(modules.slice(0, 1)) }),
				pane({ type: 'table', bindings: bind(numbers.slice(14, 40)) }),
			),
			column(
				pane({ type: 'graph', bindings: bind(numbers.slice(40, 48)) }),
				pane({ type: 'console', bindings: bind(strings.slice(0, 1)) }),
				pane({ type: 'controller' }),
			),
			column(
				pane({ type: 'graph', bindings: bind(numbers.slice(48, 52)) }),
				pane({ type: 'table', bindings: bind([...strings.slice(0, 10), ...pose3ds.slice(0, 1)]) }),
				pane({ type: 'graph', bindings: bind(numbers.slice(52, 60)) }),
			),
		],
	};
}

type Destination = { link: string; ready: { selector: string; text?: string } };

/** Opens the log and makes a one-graph dashboard and two twelve-pane ones, saved for each sample's fresh context */
export async function prepareNavigation(browser: Browser, target: ChromeTarget, fixtureUrl: string, signal: string) {
	const context = await newChromeContext(browser, target);
	try {
		await context.addInitScript(installAgent);
		const page = await context.newPage();
		page.setDefaultTimeout(timeout);
		await page.goto(target.url);
		await waitForChromeReady(page, target);
		await agent(page, 'source_update', { url: fixtureUrl });
		const entries = await agent<Listed[]>(page, 'entry_list', {});
		const layout = complexLayout(entries);
		const ids = {
			simple: (
				await agent<{ id: string }>(page, 'dashboard_create', {
					name: 'Simple',
					layout: pane({ type: 'graph', bindings: bind([signal]) }),
				})
			).id,
			complex: (await agent<{ id: string }>(page, 'dashboard_create', { name: 'Complex', layout })).id,
			complex2: (await agent<{ id: string }>(page, 'dashboard_create', { name: 'Complex 2', layout })).id,
		};
		// Dashboards are saved to local storage after a short delay
		await page.waitForTimeout(1000);
		return { ids, storageState: await context.storageState() };
	} finally {
		await context.close();
	}
}

/** Time from releasing the click on a link to the end of the frame that first shows the page */
async function navigate(page: Page, { link, ready }: Destination) {
	const element = page.locator(link).first();
	await element.scrollIntoViewIfNeeded();
	const box = await element.boundingBox();
	if (!box) throw new Error(`${link} isn't visible.`);
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.waitForTimeout(settleMs);
	// Listening before the click, so the click can't arrive first
	await page.evaluate((ready) => {
		(globalThis as AgentWindow).__doglogNavigation = new Promise<number>((resolve) => {
			addEventListener(
				'pointerup',
				(event) => {
					const shown = () =>
						[...document.querySelectorAll(ready.selector)].some(
							(element) =>
								element.checkVisibility() && (ready.text === undefined || element.textContent?.trim() === ready.text),
						);
					const check = () => {
						if (!shown()) {
							requestAnimationFrame(check);
							return;
						}
						// The frame it's first in is presented after this animation frame's rendering, so a task queued from
						// it runs once that frame's main-thread work is done
						requestAnimationFrame(() => {
							const channel = new MessageChannel();
							channel.port1.onmessage = () => resolve(performance.now() - event.timeStamp);
							channel.port2.postMessage(undefined);
						});
					};
					check();
				},
				{ once: true, capture: true },
			);
		});
	}, ready);
	await page.mouse.down();
	await page.mouse.up();
	return page.evaluate(() => (globalThis as AgentWindow).__doglogNavigation!);
}

/** Switches between pages with a log open, in the same order every sample, after visiting each once */
export async function measureNavigation(
	browser: Browser,
	target: ChromeTarget,
	fixtureUrl: string,
	prepared: Awaited<ReturnType<typeof prepareNavigation>>,
) {
	const context = await newChromeContext(browser, target, prepared.storageState);
	try {
		await context.addInitScript(installAgent);
		const page = await context.newPage();
		page.setDefaultTimeout(timeout);
		await page.goto(target.url);
		await waitForChromeReady(page, target);
		await agent(page, 'source_update', { url: fixtureUrl });
		const dashboard = (id: string): Destination => ({
			link: `a[href="/dashboards/${id}"]`,
			ready: { selector: `[data-capture-dashboard="${id}"] canvas` },
		});
		const pages = {
			logs: { link: 'a[href="/logs"]', ready: { selector: 'main' } },
			settings: { link: 'a[href="/settings"]', ready: { selector: 'main :is(h1, h2)', text: 'Settings' } },
			simple: dashboard(prepared.ids.simple),
			complex: dashboard(prepared.ids.complex),
			complex2: dashboard(prepared.ids.complex2),
		};
		// Loads each page's code and lets the log finish its follow-up work, so samples measure switching, not first visits
		for (const name of ['settings', 'complex2', 'complex', 'simple', 'logs'] as const)
			await navigate(page, pages[name]);
		const logsToSimpleMs = await navigate(page, pages.simple);
		const simpleToComplexMs = await navigate(page, pages.complex);
		const complexToComplexMs = await navigate(page, pages.complex2);
		const complexToSettingsMs = await navigate(page, pages.settings);
		const settingsToComplexMs = await navigate(page, pages.complex);
		if (
			await page.evaluate(() => performance.getEntriesByType('visibility-state').some(({ name }) => name === 'hidden'))
		) {
			throw new Error('Chrome hid the benchmark page while switching pages.');
		}
		return { logsToSimpleMs, simpleToComplexMs, complexToComplexMs, settingsToComplexMs, complexToSettingsMs };
	} finally {
		await context.close();
	}
}
