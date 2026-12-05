import { LogWriter } from '../studio/src/data/synthetic-log.ts';

export const widgetWorkloads = [
	'graph-history',
	'graph-series',
	'graph-categories',
	'table-rows',
	'table-columns',
	'histogram',
	'console',
	'field-2d',
	'field-3d',
	'robot',
	'swerve',
	'controller',
] as const;

export type WidgetWorkload = (typeof widgetWorkloads)[number];
export const widgetScales = ['baseline', 'stress'] as const;
export type WidgetScale = (typeof widgetScales)[number];

type Widget = { type: string; bindings?: { entry: string; role?: string }[]; options?: Record<string, string> };
export type WidgetReady = { selector: string; text?: string; count?: number };
type Fixture = {
	load: string;
	widget: Widget;
	ready: WidgetReady;
	interaction: 'playback' | 'zoom' | 'filter';
	filterCount?: number;
};

const encoder = new TextEncoder();
const duration = 12_000_000; // Microseconds; every playback window stays within the fixture.
const bindings = (names: string[]) => names.map((entry) => ({ entry }));

function timestamp(index: number, count: number) {
	return Math.floor((index * duration) / count);
}

function writeFixture(log: LogWriter, workload: WidgetWorkload, stress: boolean): Fixture {
	switch (workload) {
		case 'graph-history':
		case 'graph-series':
		case 'table-rows':
		case 'table-columns':
		case 'histogram': {
			const wide = workload === 'graph-series' || workload === 'table-columns';
			const series = wide && stress ? 30 : 4; // The maximum number of bindings a widget accepts is 30.
			const samples = !stress || wide ? 2_000 : workload === 'table-rows' ? 100_000 : 250_000;
			const type = workload.split('-')[0]!;
			const names = Array.from({ length: series }, (_, i) => `/Signal/${i}`);
			const ids = names.map((name) => log.start(name, 'double'));
			for (let i = 0; i < samples; i++) {
				for (const [j, id] of ids.entries()) {
					// Stagger table samples instead of optimizing away the merge with shared timestamps.
					const t = timestamp(i, samples) + (type === 'table' ? j : 0);
					const mixed = Math.imul(i + 32768 * j, 0x9e3779b1);
					log.doubles(id, t, 1, () => (mixed ^ (mixed >>> 13)) / 2 ** 31 + j / 20);
				}
			}
			return {
				load: `${series} series × ${samples.toLocaleString('en-US')} samples`,
				widget: { type, bindings: bindings(names) },
				ready:
					type === 'table'
						? { selector: '[data-table-time]' }
						: type === 'histogram'
							? {
									selector: '[aria-label="Summary"] tbody tr > :nth-child(2)',
									text: samples.toLocaleString('en-US'),
									count: series,
								}
							: { selector: '.uplot canvas' },
				interaction: type === 'table' ? 'playback' : 'zoom',
			};
		}
		case 'graph-categories':
		case 'console': {
			const graph = workload === 'graph-categories';
			const names = graph ? ['/State'] : ['/console', '/messages'];
			const ids = names.map((name) => log.start(name, 'string'));
			const samples = graph ? 50_000 : stress ? 250_000 : 5_000;
			for (let i = 0; i < samples; i++) {
				const text = graph ? `State-${stress ? i : i % 8}` : `${i % 10 === 0 ? 'CAN timeout' : 'Loop OK'} ${i}`;
				log.raw(ids[i % ids.length]!, timestamp(i, samples), encoder.encode(text));
			}
			return {
				load: graph
					? `50,000 samples; ${stress ? '50,000' : '8'} distinct values`
					: `${samples.toLocaleString('en-US')} messages across 2 entries`,
				widget: { type: graph ? 'graph' : 'console', bindings: bindings(names) },
				ready: { selector: graph ? 'canvas' : '[role="log"]', ...(!graph && { text: `Loop OK ${samples - 1}` }) },
				interaction: graph ? 'zoom' : 'filter',
				...(!graph && { filterCount: samples / 10 }),
			};
		}
		case 'field-2d':
		case 'field-3d': {
			const view = workload === 'field-3d' ? '3d' : '2d';
			// Keep the 3D case short enough for software renderers while still exercising a dense path.
			const markers = !stress ? 32 : view === '3d' ? 256 : 4096;
			const pathPoints = stress ? 4096 : 32;
			const names = ['/Field/Targets', '/Field/Path'];
			log.raw(log.start('/.schema/struct:Translation2d', 'structschema'), 0, encoder.encode('double x;double y'));
			const ids = names.map((name) => log.start(name, 'struct:Translation2d[]'));
			for (let frame = 0; frame < 120; frame++) {
				for (const [i, id] of ids.entries()) {
					const points = i === 0 ? markers : pathPoints;
					log.doubles(id, timestamp(frame, 120), points * 2, (j) => {
						const point = j >>> 1;
						const along = point / (points - 1);
						const x = i === 0 ? ((point * 13) % 137) / 10 : 13 * along;
						const y = i === 0 ? ((point * 17) % 53) / 10 : 3 + 1.5 * Math.sin(along * 10);
						return j % 2 === 0 ? 1 + x + frame / 120 : 1 + y;
					});
				}
			}
			return {
				load: `${markers.toLocaleString('en-US')} markers + ${pathPoints.toLocaleString('en-US')} path points per update`,
				widget: {
					type: 'field',
					bindings: [{ entry: names[0]!, role: 'points' }, ...bindings(names.slice(1))],
					options: { view, stagedGamePieces: 'hidden' },
				},
				ready: {
					selector:
						view === '3d'
							? '[role="application"][aria-label^="Robot poses"]:not([data-capture-pending]) canvas'
							: 'svg[aria-label^="Robot poses"] [data-binding-id] path',
				},
				interaction: 'playback',
			};
		}
		case 'robot': {
			const ligaments = stress ? 256 : 8;
			const root = '/Mechanism/Root';
			log.raw(log.start('/Mechanism/.type', 'string'), 0, encoder.encode('Mechanism2d'));
			log.doubles(log.start('/Mechanism/dims', 'double[]'), 0, 2, () => 10);
			log.doubles(log.start(`${root}/position`, 'double[]'), 0, 2, () => 5);
			const angles = Array.from({ length: ligaments }, (_, i) => {
				const name = `${root}/Link${i}`;
				log.doubles(log.start(`${name}/length`, 'double'), 0, 1, () => 1 + (i % 7) / 2);
				return log.start(`${name}/angle`, 'double');
			});
			for (let i = 0; i < 600; i++) {
				angles.forEach((id, j) => log.doubles(id, timestamp(i, 600), 1, () => i + j * 19));
			}
			return {
				load: `${ligaments} animated ligaments`,
				widget: { type: 'robot', bindings: bindings(['/Mechanism']), options: { view: '2d' } },
				ready: { selector: 'svg[aria-label="Mechanism"] line', count: ligaments },
				interaction: 'playback',
			};
		}
		case 'swerve': {
			const traces = stress ? 16 : 2;
			const samples = stress ? 20_000 : 3_000;
			log.raw(log.start('/.schema/struct:Rotation2d', 'structschema'), 0, encoder.encode('double value'));
			log.raw(
				log.start('/.schema/struct:SwerveModuleState', 'structschema'),
				0,
				encoder.encode('double speed;Rotation2d angle'),
			);
			const names = Array.from({ length: traces }, (_, i) => `/Swerve/ModuleState${i}`);
			const ids = names.map((name) => log.start(name, 'struct:SwerveModuleState[]'));
			for (let i = 0; i < samples; i++) {
				ids.forEach((id, j) => log.doubles(id, timestamp(i, samples), 8, (k) => 2 + Math.sin(i / 43 + j + k)));
			}
			return {
				load: `${traces} four-module traces × ${samples.toLocaleString('en-US')} samples`,
				widget: { type: 'swerve', bindings: bindings(names) },
				ready: { selector: 'svg[aria-label="Swerve drive"]' },
				interaction: 'playback',
			};
		}
		case 'controller': {
			const samples = stress ? 250_000 : 5_000;
			const axes = log.start('/DS:joystick0/axes', 'double[]');
			const buttons = log.start('/DS:joystick0/buttons', 'boolean[]');
			const pressed = Uint8Array.of(1, 0, 0, 1, 0, 0, 0, 0, 0, 0);
			for (let i = 0; i < samples; i++) {
				const t = timestamp(i, samples);
				log.doubles(axes, t, 6, (j) => Math.sin(i / 23 + j));
				pressed[0] = Math.floor(i / 13) % 2;
				log.raw(buttons, t, pressed);
			}
			return {
				load: `${samples.toLocaleString('en-US')} samples each of axes and buttons`,
				widget: { type: 'controller', options: { controller: '0' } },
				ready: { selector: 'svg[aria-label="Controller 0"]' },
				interaction: 'playback',
			};
		}
	}
}

export function widgetFixture(workload: WidgetWorkload, scale: WidgetScale) {
	const log = new LogWriter(24 * 2 ** 20);
	const fixture = writeFixture(log, workload, scale === 'stress');
	return { ...fixture, bytes: Buffer.from(log.bytes.buffer, 0, log.offset) };
}
