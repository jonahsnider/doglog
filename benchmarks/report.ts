import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { type WidgetScale, type WidgetWorkload, widgetScales, widgetWorkloads } from './widget-fixtures.ts';

type Benchmark =
	| 'startup:macos'
	| 'startup:chrome'
	| 'size:macos'
	| 'size:windows'
	| 'wpilog:chrome'
	| 'wpilog:macos'
	| 'hoot:macos'
	| 'field:chrome'
	| 'widgets:chrome'
	| 'navigation:chrome';
type MetricKey =
	| 'firstWindowMs'
	| 'readyMs'
	| 'mainFrameLcpMs'
	| 'mainFrameCls'
	| 'workspaceLcpMs'
	| 'workspaceCls'
	| 'installedBytes'
	| 'applicationSupportBytes'
	| 'installerBytes'
	| 'idleFootprintBytes'
	| 'loadedFootprintBytes'
	| 'openGraphMs'
	| 'openGraphMaxRafGapMs'
	| 'playClickToPauseControlMs'
	| 'firstFieldMs'
	| 'widgetReadyMs'
	| 'widgetZoomMs'
	| 'widgetFilterMs'
	| 'playbackP95GapMs'
	| 'playbackMaxGapMs'
	| 'timelineReadyMs'
	| `${'logsToSimple' | 'simpleToComplex' | 'complexToComplex' | 'settingsToComplex' | 'complexToSettings'}${'Ms' | 'HoveredMs' | 'HoverFrameGapMs'}`;
type Metric = { key: MetricKey; label: string; unit?: 'ms' | 'bytes'; compare?: true };
type Sample = Partial<Record<MetricKey, number | null>> & {
	benchmark: Benchmark;
	app: string;
	version: string;
	run: number;
	os: string;
	arch: string;
	cpu?: string;
	browserVersion?: string;
	renderer?: string;
	headless?: boolean;
	bundleID?: string;
	bundleArch?: string;
	build?: string;
	installer?: string;
	url?: string;
	logName?: string;
	logBytes?: number;
	logSha256?: string;
	signal?: string;
	baselineSignal?: string;
	workload?: WidgetWorkload;
	scale?: WidgetScale;
	load?: string;
	error?: string;
};

const localLogMetrics: Metric[] = [
	{ key: 'openGraphMs', label: 'Open log to first visible data line', unit: 'ms', compare: true },
	{ key: 'timelineReadyMs', label: 'Open log to loaded timeline (Studio only)', unit: 'ms' },
	{ key: 'loadedFootprintBytes', label: 'Memory footprint with graph open', unit: 'bytes', compare: true },
];

const benchmarks: Record<Benchmark, { title: string; baseline: string; metrics: Metric[] }> = {
	'startup:macos': {
		title: 'macOS startup',
		baseline: 'AdvantageScope',
		metrics: [
			{ key: 'firstWindowMs', label: 'Launch to first visible window', unit: 'ms', compare: true },
			{ key: 'idleFootprintBytes', label: 'Idle memory footprint', unit: 'bytes', compare: true },
		],
	},
	'startup:chrome': {
		title: 'Chrome startup',
		baseline: 'AdvantageScope Lite',
		metrics: [
			{ key: 'readyMs', label: 'Navigation to app ready', unit: 'ms', compare: true },
			{ key: 'mainFrameLcpMs', label: 'Top-level LCP', unit: 'ms' },
			{ key: 'mainFrameCls', label: 'Top-level CLS' },
			{ key: 'workspaceLcpMs', label: 'Workspace frame LCP (Lite only)', unit: 'ms' },
			{ key: 'workspaceCls', label: 'Workspace frame CLS (Lite only)' },
		],
	},
	'wpilog:chrome': {
		title: 'Chrome WPILOG (URL)',
		baseline: 'AdvantageScope Lite',
		metrics: [
			{ key: 'openGraphMs', label: 'Open log to first data line drawn', unit: 'ms', compare: true },
			{ key: 'openGraphMaxRafGapMs', label: 'Longest animation callback gap while opening', unit: 'ms', compare: true },
			{ key: 'playClickToPauseControlMs', label: 'Play click to Pause control update', unit: 'ms', compare: true },
		],
	},
	'wpilog:macos': {
		title: 'macOS WPILOG (local file)',
		baseline: 'AdvantageScope',
		metrics: localLogMetrics,
	},
	'hoot:macos': {
		title: 'macOS HOOT (local file)',
		baseline: 'AdvantageScope',
		metrics: localLogMetrics,
	},
	'field:chrome': {
		title: 'Chrome 3D field',
		baseline: 'AdvantageScope Lite',
		metrics: [{ key: 'firstFieldMs', label: 'Open 3D view to first field model draw', unit: 'ms', compare: true }],
	},
	'widgets:chrome': {
		title: 'Chrome widget stress',
		baseline: 'Baseline workload',
		metrics: [
			{ key: 'widgetReadyMs', label: 'Open dashboard', unit: 'ms' },
			{ key: 'widgetZoomMs', label: 'Time zoom', unit: 'ms' },
			{ key: 'widgetFilterMs', label: 'Apply filter', unit: 'ms' },
			{ key: 'playbackP95GapMs', label: 'Playback p95 callback gap', unit: 'ms' },
			{ key: 'playbackMaxGapMs', label: 'Playback max callback gap', unit: 'ms' },
		],
	},
	'navigation:chrome': {
		title: 'Chrome page switching',
		baseline: 'AdvantageScope Lite',
		metrics: (
			[
				['logsToSimple', 'Logs to one-graph dashboard'],
				['simpleToComplex', 'One-graph to twelve-pane dashboard'],
				['complexToComplex', 'Twelve-pane to another twelve-pane dashboard'],
				['settingsToComplex', 'Settings to twelve-pane dashboard'],
				['complexToSettings', 'Twelve-pane dashboard to Settings'],
			] as const
		).flatMap(([key, label]) => [
			{ key: `${key}Ms`, label, unit: 'ms' as const },
			{ key: `${key}HoveredMs`, label: `${label}, hovered first`, unit: 'ms' as const },
			{ key: `${key}HoverFrameGapMs`, label: `${label}, longest frame while hovering`, unit: 'ms' as const },
		]),
	},
	'size:macos': {
		title: 'macOS size',
		baseline: 'AdvantageScope',
		metrics: [
			{ key: 'installedBytes', label: 'App bundle (disk usage)', unit: 'bytes', compare: true },
			{ key: 'applicationSupportBytes', label: 'Application Support (disk usage)', unit: 'bytes' },
			{ key: 'installerBytes', label: 'Installer download (.dmg)', unit: 'bytes', compare: true },
		],
	},
	'size:windows': {
		title: 'Windows size',
		baseline: 'AdvantageScope',
		metrics: [
			{ key: 'installedBytes', label: 'Install folder (file sizes)', unit: 'bytes', compare: true },
			{ key: 'applicationSupportBytes', label: 'Roaming app data (file sizes)', unit: 'bytes' },
			{ key: 'installerBytes', label: 'Installer download (.exe)', unit: 'bytes', compare: true },
		],
	},
};

function readSample(line: string): Sample {
	const sample = JSON.parse(line) as Sample | null;
	if (
		!sample ||
		!Object.hasOwn(benchmarks, sample.benchmark) ||
		typeof sample.app !== 'string' ||
		typeof sample.version !== 'string' ||
		typeof sample.os !== 'string' ||
		typeof sample.arch !== 'string' ||
		(sample.error !== undefined && typeof sample.error !== 'string') ||
		!Number.isSafeInteger(sample.run)
	) {
		throw new Error('Invalid benchmark sample.');
	}
	if (
		(sample.benchmark === 'wpilog:chrome' ||
			sample.benchmark === 'navigation:chrome' ||
			sample.benchmark === 'wpilog:macos' ||
			sample.benchmark === 'hoot:macos') &&
		(!sample.logName || !sample.logBytes || !sample.logSha256 || !sample.signal)
	) {
		throw new Error('Log samples require the log name, size, SHA-256, and signal.');
	}
	if (
		sample.benchmark === 'widgets:chrome' &&
		(sample.app !== 'studio' ||
			!sample.workload ||
			!widgetWorkloads.includes(sample.workload) ||
			!sample.scale ||
			!widgetScales.includes(sample.scale) ||
			typeof sample.load !== 'string')
	) {
		throw new Error('Widget samples require a Studio target, workload, scale, and load description.');
	}
	return sample;
}

function describe(samples: Sample[], metric: Metric) {
	const values = samples
		.filter((sample) => sample.error === undefined)
		.map((sample) => sample[metric.key])
		.filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0)
		.sort((a, b) => a - b);
	const n = values.length;
	if (n === 0) return { label: samples.length ? 'No measurement' : 'Not run', median: undefined };
	const median = (values[Math.floor((n - 1) / 2)]! + values[Math.floor(n / 2)]!) / 2;
	const format = (value: number) =>
		metric.unit === 'bytes'
			? `${(value / 2 ** 20).toFixed(1)} MiB`
			: metric.unit === 'ms'
				? `${value.toFixed(1)} ms`
				: value.toFixed(5);
	if (metric.key === 'installedBytes' || metric.key === 'applicationSupportBytes' || metric.key === 'installerBytes')
		return { label: format(median), median };
	const range = n > 1 ? `${format(values[0]!)}–${format(values[n - 1]!)}; ` : '';
	return { label: `${format(median)} (${range}n=${n})`, median };
}

function compare(
	studio: number | undefined,
	baseline: number | undefined,
	metric: Metric,
	mixedArchitectures: boolean,
) {
	if (!metric.compare) return 'Not comparable';
	if (studio === undefined || baseline === undefined || baseline === 0) return '—';
	if (mixedArchitectures) return 'Different architectures';
	if (studio === baseline) return metric.unit === 'bytes' ? 'Same size' : 'Same median';
	const percent = (Math.abs(studio - baseline) / baseline) * 100;
	const difference =
		metric.unit === 'bytes'
			? studio < baseline
				? 'smaller'
				: 'larger'
			: studio < baseline
				? 'less time'
				: 'more time';
	return `${percent < 0.1 ? '<0.1' : percent.toFixed(1)}% ${difference}`;
}

function appSide(sample: Sample) {
	if (sample.benchmark.endsWith(':chrome')) {
		if (sample.app === 'studio' || sample.app === 'lite') return sample.app === 'studio' ? 'studio' : 'baseline';
	} else {
		if (sample.bundleID === 'studio.doglog') return 'studio';
		if (sample.bundleID === 'org.littletonrobotics.advantagescope') return 'baseline';
	}
	throw new Error(`Unrecognized benchmark target: ${sample.app}`);
}

function environment({
	benchmark,
	os,
	arch,
	cpu,
	browserVersion,
	renderer,
	headless,
	logBytes,
	logSha256,
	signal,
	baselineSignal,
}: Sample) {
	return JSON.stringify([
		benchmark,
		os,
		arch,
		cpu,
		browserVersion,
		renderer,
		headless,
		logBytes,
		logSha256,
		signal,
		baselineSignal,
	]);
}

function target({ app, version, build, url, bundleArch, installer }: Sample) {
	return JSON.stringify([app, version, build, url, bundleArch, installer]);
}

function versionLabel(name: string, sample: Sample | undefined) {
	if (!sample) return `${name} (not run)`;
	const build = sample.build && sample.build !== sample.version ? ` (build ${sample.build})` : '';
	const architecture = sample.bundleArch ? ` (${sample.bundleArch})` : '';
	return `${name} ${sample.version}${build}${architecture}`;
}

function widgetSection(file: string, first: Sample, samples: Sample[], machine: string) {
	const { title, metrics } = benchmarks['widgets:chrome'];
	const setup = environment(first);
	const build = target(first);
	if (samples.some((sample) => environment(sample) !== setup || target(sample) !== build)) {
		throw new Error(`${file}: mixed benchmark, environment, or app builds.`);
	}
	const lines = [
		`## ${title} (${basename(file)})`,
		'',
		machine,
		'',
		...(first.renderer ? [`Renderer: ${first.renderer}`, ''] : []),
		versionLabel('Studio', first),
		'',
		'| Workload | Metric | Baseline | Stress |',
		'| --- | --- | --- | --- |',
	];
	for (const workload of widgetWorkloads) {
		const group = samples.filter((sample) => sample.workload === workload);
		if (!group.length) continue;
		const baseline = group.filter((sample) => sample.scale === 'baseline');
		const stress = group.filter((sample) => sample.scale === 'stress');
		if ([baseline, stress].some((side) => side.some((sample) => sample.load !== side[0]?.load))) {
			throw new Error(`${file}: mixed fixture sizes for ${workload}.`);
		}
		lines.push(`| **${workload}** | Fixture | ${baseline[0]?.load ?? 'Not run'} | ${stress[0]?.load ?? 'Not run'} |`);
		for (const metric of metrics) {
			if (metric.key !== 'widgetReadyMs' && !group.some((sample) => sample[metric.key] !== undefined)) continue;
			lines.push(`| | ${metric.label} | ${describe(baseline, metric).label} | ${describe(stress, metric).label} |`);
		}
	}
	lines.push(
		'',
		'Widget timings start after log import and use the first render opportunity with the expected result, not compositor presentation or INP. Playback samples animation callback gaps for at least 1.5 seconds, not GPU FPS.',
	);
	for (const { error, workload, scale, run } of samples) {
		if (error !== undefined)
			lines.push('', `- **Failed:** ${workload}, ${scale}, run ${run}: ${error.split('\n', 1)[0]}`);
	}
	return lines.join('\n');
}

async function reportSection(file: string) {
	const samples = (await readFile(file, 'utf8')).split('\n').flatMap((line, i) => {
		if (!line.trim()) return [];
		try {
			return [readSample(line)];
		} catch (error) {
			throw new Error(`${file}:${i + 1}: ${error instanceof Error ? error.message : String(error)}`);
		}
	});
	const first = samples[0];
	if (!first) throw new Error(`${file}: no samples`);
	const machine = [
		first.cpu,
		first.os,
		first.arch,
		first.browserVersion && `Chrome ${first.browserVersion}${first.headless ? ' (headless)' : ''}`,
	]
		.filter(Boolean)
		.join(', ');
	if (first.benchmark === 'widgets:chrome') return widgetSection(file, first, samples, machine);

	const { title, baseline: baselineName, metrics } = benchmarks[first.benchmark];
	const setup = environment(first);
	const byApp: Record<ReturnType<typeof appSide>, Sample[]> = { studio: [], baseline: [] };
	for (const sample of samples) {
		const app = byApp[appSide(sample)];
		if (environment(sample) !== setup || (app[0] && target(app[0]) !== target(sample))) {
			throw new Error(`${file}: mixed benchmark, environment, workload, or app builds. Pass one comparison per file.`);
		}
		app.push(sample);
	}

	const section = [
		`## ${title} (${basename(file)})`,
		'',
		machine,
		'',
		`${versionLabel('Studio', byApp.studio[0])} vs. ${versionLabel(baselineName, byApp.baseline[0])}`,
		'',
		`| Benchmark | Studio | ${baselineName} | Studio vs. baseline |`,
		'| --- | --- | --- | --- |',
	];
	const studioArch = byApp.studio[0]?.bundleArch;
	const baselineArch = byApp.baseline[0]?.bundleArch;
	const mixedArchitectures =
		(first.benchmark === 'size:macos' && studioArch !== baselineArch) ||
		(first.benchmark === 'size:windows' && !!studioArch && !!baselineArch && studioArch !== baselineArch);
	for (const metric of metrics) {
		const studio = describe(byApp.studio, metric);
		const baseline = describe(byApp.baseline, metric);
		section.push(
			`| ${metric.label} | ${studio.label} | ${baseline.label} | ${compare(studio.median, baseline.median, metric, mixedArchitectures)} |`,
		);
	}
	if (first.benchmark === 'startup:macos') {
		section.push(
			'',
			'Idle footprint is measured five seconds after the first visible window, with no log open. It includes helpers attributed to each app by macOS.',
		);
	}
	if (first.benchmark === 'startup:chrome') {
		section.push(
			'',
			'Top-level LCP and CLS exclude the Lite workspace iframe. Lite workspace metrics are measured separately from that frame’s navigation, not added to the shell metrics. These are startup snapshots taken at five seconds or 500 ms after app ready, whichever is later. Compare navigation to app ready instead.',
		);
	}
	if (first.benchmark === 'wpilog:chrome' || first.benchmark === 'wpilog:macos' || first.benchmark === 'hoot:macos') {
		const signal =
			first.baselineSignal && first.baselineSignal !== first.signal
				? `Signals: Studio \`${first.signal}\`, AdvantageScope \`${first.baselineSignal}\`.`
				: `Signal: \`${first.signal}\`.`;
		section.push(
			'',
			`Log: \`${first.logName}\` (${(first.logBytes! / 2 ** 20).toFixed(1)} MiB). ${signal}`,
			`SHA-256: \`${first.logSha256}\`.`,
			'',
			first.benchmark === 'wpilog:chrome'
				? 'Both apps open the same log over loopback HTTP with one graph already configured, 2 s after the page finishes loading so startup work is done. Timing ends at the first data line drawn to the canvas, not full import or a compositor paint.'
				: 'Both apps open the same warm-cache file from their native file picker. Timing ends at the first visible trace in a window capture. The memory snapshot includes app helpers and is taken five seconds after the trace appears and, in Studio, after the timeline enables playback. Neither measurement forces apps to decode unplotted fields.',
		);
	}
	if (first.benchmark === 'wpilog:chrome') {
		section.push(
			'',
			'Animation callback gaps measure main-thread cadence, not GPU FPS. The Play check times from the mouse release to the control’s DOM update, not presentation or INP.',
		);
	}
	if (first.benchmark === 'navigation:chrome') {
		section.push(
			'',
			`Log: \`${first.logName}\` (${(first.logBytes! / 2 ** 20).toFixed(1)} MiB), open in Studio only. Times run from releasing the click on a sidebar link to the end of the frame that first shows the page, after visiting each page once. Plain times click as soon as the pointer reaches the link, "hovered first" rests it there for 300 ms, and the longest frame is the current page's while it rests. The twelve-pane dashboards have graphs, tables, a histogram, a field, swerve, console, and controller.`,
		);
	}
	if (first.benchmark === 'field:chrome') {
		section.push(
			'',
			'Uses the stock 2026 field with no log or robot model loaded. Measures the first WebGL draw submission for the field model, not compositor presentation. Studio can start preparing the field while its 2D widget is open.',
		);
	}
	if (first.benchmark === 'size:macos') {
		const studioDmg = byApp.studio[0]?.installer;
		const scopeDmg = byApp.baseline[0]?.installer;
		section.push(
			'',
			'App bundle size is allocated disk space on this machine. Application Support reports allocated disk space for `~/Library/Application Support/AdvantageScope` when present. Installer size is the file length.',
			studioDmg && scopeDmg ? `Installers: ${studioDmg} and ${scopeDmg}.` : 'No installer files supplied.',
		);
	}
	if (first.benchmark === 'size:windows') {
		const studioExe = byApp.studio[0]?.installer;
		const scopeExe = byApp.baseline[0]?.installer;
		section.push(
			'',
			'Install folder sizes are measured on Windows only, as the total size of the files in the folder each app’s uninstall entry names. Studio also uses the system WebView2 runtime, which isn’t counted. Roaming app data is `%APPDATA%\\AdvantageScope` when present. Installer size is the file length.',
			studioExe && scopeExe ? `Installers: ${studioExe} and ${scopeExe}.` : 'No installer files supplied.',
		);
	}
	const failed = samples.filter((sample) => sample.error !== undefined);
	if (failed.length) {
		section.push('', `**Failed samples (${failed.length})**`);
		for (const sample of failed) {
			const name = appSide(sample) === 'studio' ? 'Studio' : baselineName;
			section.push(`- ${name}, run ${sample.run}: ${sample.error?.split('\n', 1)[0]}`);
		}
	}
	return section.join('\n');
}

const usage = 'Usage: pnpm --silent --filter @doglog/benchmarks report <results.jsonl> [<results.jsonl> ...]';
const files = process.argv.slice(2);
try {
	if (files[0] === '--help') {
		console.log(usage);
	} else {
		if (!files.length) throw new Error(usage);
		const cwd = process.env['INIT_CWD'] ?? process.cwd();
		const sections = await Promise.all(files.map((file) => reportSection(resolve(cwd, file))));
		console.log(
			[
				'# Benchmark comparison',
				'Timing and browser vitals show medians, min–max ranges, and sample counts (`n`). Lower is better.',
				...sections,
			].join('\n\n'),
		);
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
}
