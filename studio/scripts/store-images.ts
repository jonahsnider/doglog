// Renders the Google Play listing's screenshots, feature graphic, and icon into `store-listing/images`, and the web app
// manifest's screenshots into `public/screenshots`. Run it with a match log's path or URL and the robot project that
// played it: `pnpm store:images <log> <robot project>`. It needs Google Chrome installed.
//
// It starts a dev server, opens the log in Chrome at phone and tablet sizes, sets up each screenshot's dashboard with
// Studio's agent commands, then frames the screenshots with their captions. The scenes' entries and times are tuned
// for the match log the current images use, update `robotName`, `phoneScenes`, and `tabletScenes` when using another one.
//
// oxlint-disable no-await-in-loop, landmines/no-fixed-sleep -- Each step drives the same page, so they go one at a time,
// and the waits let widgets finish drawing, which Studio has no state for
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer, type Server } from 'node:net';
import { basename, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { type BrowserContext, chromium, type Page } from 'playwright-core';
import { parse as parseJsonc } from 'jsonc-parser';
import * as z from 'zod';

const studioDir = join(import.meta.dirname, '..');
const outputDir = join(studioDir, 'store-listing', 'images');
const screenshotsDir = join(studioDir, 'public', 'screenshots');
/** The web app manifest's `screenshots`, which `vite.config.ts` reads */
const manifestScreenshotsFile = join(studioDir, 'store-listing', 'manifest-screenshots.json');

/** Phones and tablets are captured at 3x, so the 1280x720 tablet layout fills Play's largest size, 3840x2160 */
const scale = 3;
const phone = { width: 360, height: 640 };
const tablet = { width: 1280, height: 720 };
/** An Android user agent, so Studio uses its phone layout's touch targets like the Android app */
const userAgent =
	'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';

/** The robot from the robot project that the screenshots draw, the one that played the match log */
const robotName = '581 Comp Bot';
const robotPose = '/Robot/Localization/EstimatedPose';
const shooterBindings = [
	{ entry: '/Robot/Shooter/TopLeft/RPM' },
	{ entry: '/Robot/Shooter/RpmSetpoint' },
	{ entry: '/Robot/Shooter/State', role: 'discrete' },
];
/** While the robot shoots from far away, with its hood all the way up */
const shotTime = 348.5;
/** The robot's CAD, its intake and hood moved by the entries in its config */
const robotWidget = { type: 'robot', options: { view: '3d', robot: robotName } };

type Scene = {
	/** Output file name, without the extension */
	file: string;
	caption: string;
	/** Dashboard to create, like `dashboard_create`'s input. Its name shows in the tablet screenshots' sidebar. */
	dashboard: { name: string; layout: object };
	/** Seconds after the log starts, as Studio shows them */
	at: number;
	/** Gets the dashboard ready after it's shown, ex. zooming */
	prepare?: (page: Page) => Promise<void>;
};

/** Phones show one pane at a time, so each phone screenshot is a dashboard with one widget */
const phoneScenes: Scene[] = [
	{
		file: 'phone-1-field',
		caption: 'Replay every match on the field',
		dashboard: {
			name: 'Match replay',
			layout: {
				kind: 'pane',
				widget: {
					type: 'field',
					options: { view: '3d', orientation: 'blue-top', robot: robotName },
					bindings: [{ entry: robotPose, role: 'robot' }],
				},
			},
		},
		at: 338,
		// Zoom toward the robot, which is beside the blue hub
		prepare: (page) => wheel(page, [{ x: 187, y: 290, count: 9, delta: -200 }]),
	},
	{
		file: 'phone-2-graph',
		caption: 'Graph any value from your logs',
		dashboard: { name: 'Shooter', layout: { kind: 'pane', widget: { type: 'graph', bindings: shooterBindings } } },
		at: 388,
		// Zoom into teleop, where the shooter spins up for each shot. Graphs share their time range, so the tablet
		// screenshots' graphs stay zoomed in too.
		prepare: (page) =>
			wheel(page, [
				{ x: 280, y: 350, count: 6, delta: -100 },
				{ x: 290, y: 350, count: 4, delta: -100 },
				{ x: 275, y: 350, count: 8, delta: -150 },
			]),
	},
	{
		file: 'phone-3-mechanisms',
		caption: 'See what every mechanism did',
		dashboard: { name: 'Mechanisms', layout: { kind: 'pane', widget: robotWidget } },
		at: shotTime,
		prepare: (page) => wheel(page, [{ x: 188, y: 344, count: 5, delta: -200 }]),
	},
];

const tabletScenes: Scene[] = [
	{
		file: 'tablet-1-overview',
		caption: 'The whole robot on one dashboard',
		dashboard: {
			name: 'Match overview',
			layout: {
				kind: 'split',
				direction: 'column',
				children: [
					{
						kind: 'pane',
						size: 0.56,
						widget: {
							type: 'field',
							options: { view: '3d', orientation: 'blue-left', robot: robotName },
							bindings: [{ entry: robotPose, role: 'robot' }],
						},
					},
					{
						kind: 'split',
						direction: 'row',
						children: [
							{ kind: 'pane', size: 0.62, widget: { type: 'graph', bindings: shooterBindings } },
							{ kind: 'pane', widget: robotWidget },
						],
					},
				],
			},
		},
		at: shotTime,
		prepare: async (page) => {
			await hideEntryBrowser(page);
			// Keep the floor labels clear of the controls in the short Robot pane.
			await wheel(page, [{ x: 1051, y: 530, count: 2, delta: -200 }]);
		},
	},
	{
		file: 'tablet-2-shooter',
		caption: 'Find out why a shot missed',
		dashboard: {
			name: 'Shooting',
			layout: {
				kind: 'split',
				direction: 'row',
				children: [
					{ kind: 'pane', size: 0.45, widget: robotWidget },
					{
						kind: 'split',
						direction: 'column',
						children: [
							{
								kind: 'pane',
								widget: {
									type: 'graph',
									bindings: [{ entry: '/Robot/ShooterHood/Angle' }, { entry: '/Robot/ShooterHood/GoalAngle' }],
								},
							},
							{ kind: 'pane', widget: { type: 'graph', bindings: shooterBindings } },
						],
					},
				],
			},
		},
		at: shotTime,
		prepare: (page) => wheel(page, [{ x: 503, y: 354, count: 5, delta: -200 }]),
	},
];

const [logArg, robotArg] = process.argv.slice(2);
if (logArg === undefined || robotArg === undefined) {
	console.error('Usage: pnpm store:images <log path or URL> <robot project folder>');
	process.exit(1);
}

await mkdir(join(outputDir, 'raw'), { recursive: true });
await mkdir(screenshotsDir, { recursive: true });
const devServer = await startDevServer();
const cwd = process.env['INIT_CWD'] ?? process.cwd();
const robotDir = resolve(cwd, robotArg);
const robotFiles = await robotProjectFiles(robotDir);
const logPath = /^https?:/u.test(logArg) ? undefined : resolve(cwd, logArg);
const fileServer = await serveFiles(
	new Map([
		...(logPath === undefined ? [] : [[`/${basename(logPath)}`, logPath] as const]),
		...robotFiles.map((file) => [`/robot/${file}`, join(robotDir, file)] as const),
	]),
);
const browser = await chromium.launch({ channel: 'chrome' });
try {
	const logUrl = logPath === undefined ? logArg : `${fileServer.origin}/${encodeURIComponent(basename(logPath))}`;
	const studio = await browser.newContext({
		viewport: phone,
		deviceScaleFactor: scale,
		userAgent,
		colorScheme: 'dark',
	});
	const shots = await captureScenes(studio, devServer.origin, logUrl);
	await studio.close();

	const frames = await browser.newContext({ deviceScaleFactor: 1 });
	const page = await frames.newPage();
	const font = await dataUrl(
		fileURLToPath(
			import.meta.resolve('@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2'),
		),
		'font/woff2',
	);

	for (const scene of phoneScenes) {
		await render(page, `${scene.file}.png`, 1080, 1920, frameHtml(font, shots.get(scene.file)!, scene.caption, false));
	}
	// Play's 10-inch tablet screenshots need at least 1080px on their short side, and its 7-inch ones fit in 1920x1080
	for (const scene of tabletScenes) {
		const shot = shots.get(scene.file)!;
		await render(page, `${scene.file}.png`, 2560, 1440, frameHtml(font, shot, scene.caption, true));
		await render(page, `${scene.file}-7in.png`, 1920, 1080, frameHtml(font, shot, scene.caption, true));
	}
	const logo = await dataUrl(join(studioDir, 'public', 'logo.svg'), 'image/svg+xml');
	await render(page, 'feature-graphic.png', 1024, 500, featureHtml(font, logo, shots.get('tablet-1-overview')!));
	const icon = await dataUrl(join(studioDir, 'assets', 'logo-maskable.svg'), 'image/svg+xml');
	// Play wants a 32-bit PNG, which a canvas encodes even for an opaque icon, unlike a screenshot
	await writeFile(join(outputDir, 'icon.png'), await encode(page, icon, 512, 512, 'image/png'));
	console.log(`Saved to ${outputDir}`);

	// The web app manifest's screenshots, for browsers' install dialogs. They leave out the captions, since the dialog
	// frames them itself and shows their labels. Phones get the narrow ones and other devices the wide ones.
	const manifestScreenshots = [];
	for (const [formFactor, scenes, width, height] of [
		['narrow', phoneScenes, 1080, 1920],
		['wide', tabletScenes, 1920, 1080],
	] as const) {
		for (const scene of scenes) {
			const src = `screenshots/${scene.file}.webp`;
			const image = await encode(page, pngDataUrl(shots.get(scene.file)!), width, height, 'image/webp');
			await writeFile(join(screenshotsDir, `${scene.file}.webp`), image);
			manifestScreenshots.push({
				src,
				sizes: `${width}x${height}`,
				type: 'image/webp',
				form_factor: formFactor,
				label: scene.caption,
			});
		}
	}
	await writeFile(manifestScreenshotsFile, `${JSON.stringify(manifestScreenshots, null, '\t')}\n`);
	console.log(`Saved the web app's screenshots to ${screenshotsDir}`);
} finally {
	await browser.close();
	fileServer.stop();
	devServer.stop();
}

/** Adds the robot project, opens the log, and captures every scene, returning each one's PNG by its file name */
async function captureScenes(context: BrowserContext, origin: string, logUrl: string): Promise<Map<string, Buffer>> {
	// Studio offers its agent commands with WebMCP, which this Chrome doesn't have, so take them from a stand-in
	await context.addInitScript(`
		globalThis.studioTools = new Map();
		Object.defineProperty(document, 'modelContext', {
			value: { registerTool: async (tool) => { globalThis.studioTools.set(tool.name, tool); } },
		});
	`);
	const page = await context.newPage();
	// Chrome can't pick a folder without a person, so copy the project into the page's private file system and answer
	// Settings' folder picker with it
	await page.goto(`${origin}/settings`);
	await page.evaluate(`(async () => {
		const project = await (await navigator.storage.getDirectory()).getDirectoryHandle('robot', { create: true });
		for (const file of ${JSON.stringify(robotFiles)}) {
			const segments = file.split('/');
			const name = segments.pop();
			let folder = project;
			for (const segment of segments) {
				folder = await folder.getDirectoryHandle(segment, { create: true });
			}
			const response = await fetch(${JSON.stringify(`${fileServer.origin}/robot/`)} + encodeURI(file));
			await response.body.pipeTo(await (await folder.getFileHandle(name, { create: true })).createWritable());
		}
		window.showDirectoryPicker = async () => project;
	})()`);
	await page.getByRole('button', { name: 'Add project' }).click();
	await page.getByText(robotName).first().waitFor();

	await page.goto(origin);
	await page.waitForFunction('globalThis.studioTools?.size > 0');
	await run(page, 'source_update', { url: logUrl });
	// Leave only the scenes' dashboards in the sidebar
	const dashboards = z.array(z.object({ id: z.string() })).parse(await run(page, 'dashboard_list'));
	for (const { id } of dashboards) {
		await run(page, 'dashboard_delete', { dashboardId: id });
	}
	const { start } = z.object({ start: z.number() }).parse(await run(page, 'timeline_get'));

	const shots = new Map<string, Buffer>();
	for (const [size, scenes] of [
		[phone, phoneScenes],
		[tablet, tabletScenes],
	] as const) {
		await page.setViewportSize(size);
		for (const scene of scenes) {
			await run(page, 'dashboard_create', scene.dashboard);
			await run(page, 'timeline_update', { time: start + scene.at });
			await page.waitForTimeout(1500);
			await scene.prepare?.(page);
			// Keep the pointer from hovering anything, which would show a tooltip or a graph's hover line
			await page.mouse.move(size.width / 2, size.height * 4);
			await page.waitForTimeout(500);
			const shot = await page.screenshot({ path: join(outputDir, 'raw', `${scene.file}.png`) });
			shots.set(scene.file, shot);
		}
	}
	return shots;
}

function run(page: Page, name: string, input: object = {}): Promise<unknown> {
	return page.evaluate(`globalThis.studioTools.get(${JSON.stringify(name)}).execute(${JSON.stringify(input)})`);
}

async function wheel(page: Page, steps: { x: number; y: number; count: number; delta: number }[]): Promise<void> {
	for (const { x, y, count, delta } of steps) {
		await page.mouse.move(x, y);
		for (let i = 0; i < count; i++) {
			await page.mouse.wheel(0, delta);
			await page.waitForTimeout(100);
		}
	}
	await page.waitForTimeout(500);
}

async function hideEntryBrowser(page: Page): Promise<void> {
	const button = page.getByRole('button', { name: 'Hide entry browser' });
	if ((await button.count()) > 0) {
		await button.click();
		await page.waitForTimeout(500);
	}
}

async function render(page: Page, file: string, width: number, height: number, body: string): Promise<void> {
	await page.setViewportSize({ width, height });
	await page.setContent(`<!doctype html><html><body style="margin:0;overflow:hidden">${body}</body></html>`);
	await page.evaluate('document.fonts.ready');
	await writeFile(join(outputDir, file), await page.screenshot());
}

/** A screenshot under its caption, on Studio's logo background and grid */
function frameHtml(font: string, shot: Buffer, caption: string, landscape: boolean): string {
	// Sizes are in viewport units, so each output size gets the same layout
	const unit = landscape ? 'vh' : 'vw';
	const width = landscape ? 84 : 80;
	return `
		${backgroundStyle(font, landscape ? '12.5vh' : '12.5vw')}
		<div class="background">
			<div class="caption" style="top:${landscape ? '6vh' : '11vw'};font-size:${landscape ? '6.8vh' : '8.2vw'}">${caption}</div>
			<img class="shot" src="${pngDataUrl(shot)}" style="top:${landscape ? '20vh' : '42vw'};width:${width}vw;border-radius:${width * 0.03}vw;box-shadow:0 0 0 0.25${unit} rgb(255 247 246 / 0.25),0 3${unit} 8${unit} rgb(0 0 0 / 0.45)">
		</div>
	`;
}

function featureHtml(font: string, logo: string, shot: Buffer): string {
	return `
		${backgroundStyle(font, '62.5px')}
		<div class="background">
			<img src="${pngDataUrl(shot)}" style="position:absolute;left:500px;top:70px;width:760px;border-radius:18px;box-shadow:0 0 0 2px rgb(255 247 246 / 0.25),0 24px 60px rgb(0 0 0 / 0.5)">
			<div style="position:absolute;left:64px;top:50%;transform:translateY(-50%);width:400px">
				<img src="${logo}" style="display:block;width:96px;height:96px;margin-bottom:28px;filter:drop-shadow(0 8px 24px rgb(0 0 0 / 0.35))">
				<div style="font-size:52px;font-weight:600;letter-spacing:-0.01em;line-height:1.05">DogLog Studio</div>
				<div style="margin-top:16px;font-size:26px;line-height:1.25;color:rgb(255 247 246 / 0.82);text-wrap:balance">Review FRC robot logs and debug robots live</div>
			</div>
		</div>
	`;
}

/** The logo's gradient and gridlines, see `LOGO.md` */
function backgroundStyle(font: string, gridSize: string): string {
	return `<style>
		@font-face { font-family: 'IBM Plex Sans'; src: url('${font}') format('woff2'); font-weight: 100 700; }
		.background {
			position: relative;
			width: 100vw;
			height: 100vh;
			overflow: hidden;
			font-family: 'IBM Plex Sans', sans-serif;
			color: #fff7f6;
			background:
				linear-gradient(to right, rgb(255 247 246 / 0.06) 2px, transparent 2px) 0 0 / ${gridSize} ${gridSize},
				linear-gradient(to bottom, rgb(255 247 246 / 0.06) 2px, transparent 2px) 0 0 / ${gridSize} ${gridSize},
				linear-gradient(180deg, #6b2322 0%, #591616 50%, #48090b 100%);
		}
		.caption {
			position: absolute;
			left: 8vw;
			right: 8vw;
			text-align: center;
			font-weight: 600;
			letter-spacing: -0.01em;
			line-height: 1.1;
			text-wrap: balance;
		}
		.shot { position: absolute; left: 50%; transform: translateX(-50%); display: block; }
	</style>`;
}

/** Draws an image at a size and encodes it in the browser, which can write WebP and always writes PNGs with alpha */
async function encode(page: Page, src: string, width: number, height: number, type: string): Promise<Buffer> {
	const base64 = z.string().parse(
		await page.evaluate(`(async () => {
			const image = new Image();
			image.src = ${JSON.stringify(src)};
			await image.decode();
			const canvas = new OffscreenCanvas(${width}, ${height});
			const context = canvas.getContext('2d');
			context.imageSmoothingQuality = 'high';
			context.drawImage(image, 0, 0, ${width}, ${height});
			const blob = await canvas.convertToBlob({ type: ${JSON.stringify(type)}, quality: 0.9 });
			return new Uint8Array(await blob.arrayBuffer()).toBase64();
		})()`),
	);
	return Buffer.from(base64, 'base64');
}

function pngDataUrl(png: Buffer): string {
	return `data:image/png;base64,${png.toString('base64')}`;
}

async function dataUrl(path: string, type: string): Promise<string> {
	return `data:${type};base64,${(await readFile(path)).toString('base64')}`;
}

/** The files Studio reads to draw `robotName`: the project's `doglog.jsonc` and the robot's models */
async function robotProjectFiles(folder: string): Promise<string[]> {
	const model = z.string().optional();
	const { robots } = z
		.object({
			robots: z.array(
				z.object({ name: z.string(), model, parts: z.record(z.string(), z.object({ model })).optional() }),
			),
		})
		.parse(parseJsonc(await readFile(join(folder, 'doglog.jsonc'), 'utf8')));
	const robot = robots.find(({ name }) => name === robotName);
	if (robot === undefined) {
		throw new Error(`${folder}/doglog.jsonc has no robot named ${robotName}`);
	}
	const models = [robot.model, ...Object.values(robot.parts ?? {}).map((part) => part.model)];
	return ['doglog.jsonc', ...models.filter((path) => path !== undefined)];
}

/** Serves files to Studio by their paths on the server, since Studio opens logs and project files from URLs */
async function serveFiles(files: ReadonlyMap<string, string>): Promise<{ origin: string; stop: () => void }> {
	const http = createHttpServer((request, response) => {
		const path = files.get(decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname));
		if (path === undefined) {
			response.writeHead(404).end();
			return;
		}
		response.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Length': statSync(path).size });
		createReadStream(path).pipe(response);
	});
	const port = await listen(http);
	return {
		origin: `http://localhost:${port}`,
		stop: () => {
			http.close();
		},
	};
}

/** Listens on a free port and returns it */
async function listen(server: Server): Promise<number> {
	server.listen(0);
	await once(server, 'listening');
	const address = server.address();
	if (typeof address !== 'object' || address === null) {
		throw new Error('The server has no port');
	}
	return address.port;
}

/** Starts Studio's dev server on a free port, since the script runs Studio's agent commands from its source */
async function startDevServer(): Promise<{ origin: string; stop: () => void }> {
	const probe = createServer();
	const port = await listen(probe);
	probe.close();
	const child = spawn('pnpm', ['exec', 'vp', 'dev', '--port', String(port), '--strictPort'], {
		cwd: studioDir,
		stdio: 'ignore',
		// Its own process group, so stopping it also stops the processes it starts
		detached: true,
	});
	const origin = `http://localhost:${port}`;
	const stop = () => {
		process.kill(-child.pid!);
	};
	for (let attempt = 0; attempt < 120; attempt++) {
		try {
			if ((await fetch(origin)).ok) {
				return { origin, stop };
			}
		} catch {
			// Not listening yet
		}
		await sleep(500);
	}
	stop();
	throw new Error(`The dev server didn't start at ${origin}`);
}
