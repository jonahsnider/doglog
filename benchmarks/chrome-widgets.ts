import { once } from 'node:events';
import type { Browser, Locator, Page } from 'playwright-core';
import { agent, installAgent } from './chrome-navigation.ts';
import { serveWpilogFixture } from './chrome-open-graph.ts';
import { type ChromeTarget, newChromeContext, waitForChromeReady } from './chrome-startup.ts';
import { widgetFixture, type WidgetReady } from './widget-fixtures.ts';

const timeout = 60_000;
const playbackMs = 1_500;
type PlaybackWindow = Window & { __doglogWidgetGaps?: number[] };

/** Input to a render opportunity with the expected output, not compositor presentation or INP. */
async function measureAction(
	page: Page,
	control: Locator,
	eventType: string,
	action: () => Promise<void>,
	ready: WidgetReady,
) {
	const mark = 'benchmark:widget-action';
	await control.evaluate(
		(element, { eventType, ready, mark }) => {
			performance.clearMeasures(mark);
			element.addEventListener(
				eventType,
				(event) => {
					if (!event.isTrusted) return;
					const poll = () => {
						const matches = [...document.querySelectorAll(ready.selector)].filter(
							(node) => node.checkVisibility() && (ready.text === undefined || node.textContent?.includes(ready.text)),
						);
						if (ready.count === undefined ? matches.length === 0 : matches.length !== ready.count) {
							requestAnimationFrame(poll);
							return;
						}
						// Give this frame a chance to render without including a Playwright round trip in the measurement.
						requestAnimationFrame(() => performance.measure(mark, { start: event.timeStamp, end: performance.now() }));
					};
					requestAnimationFrame(poll);
				},
				{ capture: true, once: true },
			);
		},
		{ eventType, ready, mark },
	);
	await action();
	try {
		const result = await page.waitForFunction(
			(name) => performance.getEntriesByName(name, 'measure')[0]?.duration,
			mark,
		);
		return (await result.jsonValue())!;
	} catch (error) {
		throw new Error(
			`No rendered widget result after ${eventType} (${ready.selector}${ready.text ? `, containing ${ready.text}` : ''}).`,
			{ cause: error },
		);
	}
}

async function measurePlayback(page: Page) {
	const slider = page.getByRole('slider', { name: 'Time', exact: true });
	const before = Number(await slider.getAttribute('aria-valuenow'));
	const play = page.getByRole('button', { name: 'Play', exact: true });
	await play.evaluate((button, duration) => {
		button.addEventListener(
			'click',
			(event) => {
				if (!event.isTrusted) return;
				const start = performance.now();
				let last: number | undefined;
				const gaps: number[] = [];
				const sample = () => {
					const now = performance.now();
					if (last !== undefined) gaps.push(now - last);
					last = now;
					if (now - start < duration || gaps.length === 0) requestAnimationFrame(sample);
					else (window as PlaybackWindow).__doglogWidgetGaps = gaps;
				};
				requestAnimationFrame(sample);
			},
			{ capture: true, once: true },
		);
	}, playbackMs);
	await play.click();
	const sample = await page.waitForFunction(() => (window as PlaybackWindow).__doglogWidgetGaps);
	const gaps = (await sample.jsonValue())!;
	// A slow renderer can reach the end before Playwright can issue another click. The context closes after this sample.
	if (Number(await slider.getAttribute('aria-valuenow')) - before < 1) {
		throw new Error('The log cursor did not advance during playback.');
	}
	gaps.sort((a, b) => a - b);
	return { playbackP95GapMs: gaps[Math.ceil(gaps.length * 0.95) - 1]!, playbackMaxGapMs: gaps.at(-1)! };
}

export async function measureWidget(browser: Browser, target: ChromeTarget, fixture: ReturnType<typeof widgetFixture>) {
	const { url, server } = await serveWpilogFixture(fixture.bytes, [target]);
	try {
		await using context = await newChromeContext(browser, target);
		await context.addInitScript(installAgent);
		const page = await context.newPage();
		page.setDefaultTimeout(timeout);
		await page.goto(target.url);
		await waitForChromeReady(page, target);
		// Set up the dashboard without samples, so the first data-dependent work is measured on the timed visit.
		const { id } = await agent<{ id: string }>(page, 'dashboard_create', {
			name: 'Widget benchmark',
			layout: { kind: 'pane', widget: fixture.widget },
		});
		await page.locator('a[href="/logs"]').first().click();
		await agent(page, 'source_update', { url });
		const entries = new Set((await agent<{ name: string }[]>(page, 'entry_list', {})).map(({ name }) => name));
		const missing = fixture.widget.bindings?.filter(({ entry }) => !entries.has(entry));
		if (missing?.length) throw new Error(`Missing fixture entries: ${missing.map(({ entry }) => entry).join(', ')}.`);
		const { end } = await agent<{ end: number }>(page, 'timeline_get', {});
		if (end < 10) throw new Error(`Expected a roughly 12-second fixture, got ${end} seconds.`);
		await agent(page, 'timeline_update', { time: fixture.interaction === 'filter' ? end : 1 });
		await page.evaluate(() => document.fonts.ready.then(() => undefined));
		// Give the imported log's follow-up work time to settle before starting the input clock.
		await page.waitForTimeout(350);
		const root = `[data-capture-dashboard="${id}"]`;
		const dashboard = page.locator(`a[href="/dashboards/${id}"]`);
		const widgetReadyMs = await measureAction(page, dashboard, 'pointerup', () => dashboard.click(), {
			...fixture.ready,
			selector: `${root} ${fixture.ready.selector}`,
		});
		let interaction: Record<string, number>;
		if (fixture.interaction === 'filter') {
			const input = page.getByRole('searchbox', { name: 'Filter messages' });
			const widgetFilterMs = await measureAction(page, input, 'input', () => input.fill('CAN timeout'), {
				selector: `${root} [role="log"]`,
				text: `CAN timeout ${(fixture.filterCount! - 1) * 10}`,
			});
			await page.getByText(`${fixture.filterCount} of ${fixture.filterCount}`, { exact: true }).waitFor();
			interaction = { widgetFilterMs };
		} else if (fixture.interaction === 'zoom') {
			const canvas = page.locator(`${root} canvas:visible`).first();
			const zoomMark = '[role="slider"][aria-label="Time"] > div > div[style*="left:"][style*="width:"]';
			if (await page.locator(zoomMark).count()) throw new Error('The timeline already shows a zoomed range.');
			// A canvas's interactive overlay receives the wheel, not the canvas itself.
			await canvas.hover({ force: true });
			const widgetZoomMs = await measureAction(page, page.locator(root), 'wheel', () => page.mouse.wheel(0, -50), {
				selector: zoomMark,
			});
			interaction = { widgetZoomMs };
		} else {
			interaction = await measurePlayback(page);
		}
		if (
			await page.evaluate(() => performance.getEntriesByType('visibility-state').some(({ name }) => name === 'hidden'))
		) {
			throw new Error('Chrome hid the benchmark page while measuring the widget.');
		}
		return { widgetReadyMs, ...interaction };
	} finally {
		await once(server.close(), 'close');
	}
}
