// The iOS app draws SF Symbols in place of Lucide's icons, so its icons match the system's. Each icon import resolves to
// the symbol's outline, from templates the SF Symbols app exports into Vite's cache when the build starts. Only iOS
// builds do this: Apple licenses the symbols for apps on its platforms, so the website and the repository leave them out.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite-plus';

/**
 * The SF Symbol for each Lucide icon. `null` keeps the Lucide icon, when no symbol fits or the only one is reserved
 * for an Apple service, ex. the iCloud symbols.
 */
const symbols: Record<string, string | null> = {
	'app-window': 'rectangle.on.rectangle',
	'arrow-down': 'arrow.down',
	'arrow-left': 'arrow.left',
	'arrow-left-right': 'arrow.left.arrow.right',
	'arrow-right': 'arrow.right',
	'arrow-up': 'arrow.up',
	'arrow-up-down': 'arrow.up.arrow.down',
	ban: 'nosign',
	binary: 'questionmark.square.dashed',
	bot: null,
	box: 'shippingbox',
	boxes: 'square.stack.3d.up',
	braces: 'curlybraces',
	cable: 'cable.connector',
	calendar: 'calendar',
	camera: 'camera',
	'case-sensitive': 'textformat',
	'chart-column': 'chart.bar',
	'chart-line': 'chart.xyaxis.line',
	check: 'checkmark',
	'check-check': 'checkmark',
	'chevron-down': 'chevron.down',
	'chevron-left': 'chevron.left',
	'chevron-right': 'chevron.right',
	'chevron-up': 'chevron.up',
	'chevrons-left': 'chevron.left.2',
	'chevrons-right': 'chevron.right.2',
	'chevrons-up-down': 'chevron.up.chevron.down',
	'circle-alert': 'exclamationmark.circle',
	'circle-arrow-up': 'arrow.up.circle',
	'circle-check': 'checkmark.circle',
	'circle-x': 'xmark.circle',
	clapperboard: 'movieclapper',
	clock: 'clock',
	cloud: 'cloud',
	'cloud-check': null,
	'cloud-off': null,
	'cloud-upload': null,
	'columns-2': 'rectangle.split.2x1',
	'columns-3': 'rectangle.split.3x1',
	compass: 'location.north.circle',
	copy: 'document.on.document',
	database: 'cylinder.split.1x2',
	download: 'square.and.arrow.down',
	'drafting-compass': 'compass.drawing',
	dumbbell: 'dumbbell',
	ellipsis: 'ellipsis',
	'external-link': 'arrow.up.right.square',
	'eye-off': 'eye.slash',
	'fast-forward': 'forward',
	file: 'document',
	'file-archive': 'zipper.page',
	'file-exclamation-point': 'exclamationmark.triangle.text.page',
	'file-plus': 'document.badge.plus',
	'file-question-mark': 'questionmark.text.page',
	'file-up': 'document.badge.arrow.up',
	'file-video': 'film',
	flag: 'flag',
	flame: 'flame',
	folder: 'folder',
	'folder-open': 'folder',
	'folder-plus': 'folder.badge.plus',
	'folder-sync': 'folder',
	funnel: 'line.3.horizontal.decrease',
	'gamepad-2': 'gamecontroller',
	gauge: 'gauge.with.needle',
	globe: 'globe',
	'grip-vertical': 'line.3.horizontal',
	'hard-drive': 'internaldrive',
	hash: 'number',
	history: 'clock.arrow.trianglehead.counterclockwise.rotate.90',
	hourglass: 'hourglass',
	house: 'house',
	image: 'photo',
	info: 'info.circle',
	'key-round': 'key',
	keyboard: 'keyboard',
	'layout-dashboard': 'rectangle.grid.2x2',
	'layout-grid-plus': 'rectangle.split.2x2',
	link: 'link',
	list: 'list.bullet',
	'list-checks': 'checklist',
	'list-ordered': 'list.number',
	'list-plus': 'text.badge.plus',
	'list-todo': 'checklist',
	'loader-circle': 'progress.indicator',
	lock: 'lock',
	'lock-open': 'lock.open',
	'log-out': 'rectangle.portrait.and.arrow.right',
	'maximize-2': 'arrow.up.left.and.arrow.down.right',
	menu: 'line.3.horizontal',
	mic: 'mic',
	'minimize-2': 'arrow.down.right.and.arrow.up.left',
	monitor: 'display',
	'monitor-down': 'display.and.arrow.down',
	'mouse-pointer-2': 'pointer.arrow',
	move: 'arrow.up.and.down.and.arrow.left.and.right',
	'move-3d': 'move.3d',
	'move-horizontal': 'arrow.left.and.right',
	'notebook-pen': 'square.and.pencil',
	palette: 'paintpalette',
	'panel-left': 'sidebar.left',
	'panel-right': 'sidebar.right',
	'panel-right-close': 'sidebar.right',
	'panel-right-open': 'sidebar.right',
	pause: 'pause.fill',
	pencil: 'pencil',
	pin: 'pin',
	play: 'play.fill',
	plus: 'plus',
	power: 'power',
	'power-off': 'poweroff',
	'radio-tower': 'antenna.radiowaves.left.and.right',
	'redo-2': 'arrow.uturn.forward',
	'refresh-cw': 'arrow.clockwise',
	regex: 'asterisk',
	'rotate-3d': 'rotate.3d',
	'rows-2': 'rectangle.split.1x2',
	ruler: 'ruler',
	search: 'magnifyingglass',
	server: 'server.rack',
	settings: 'gearshape',
	'settings-2': 'gearshape.2',
	shapes: 'square.on.circle',
	'shield-alert': 'exclamationmark.shield',
	sigma: 'sum',
	'skip-back': 'backward.end.fill',
	'skip-forward': 'forward.end.fill',
	'sliders-horizontal': 'slider.horizontal.3',
	smartphone: 'iphone',
	sparkles: 'sparkles',
	spline: 'point.topleft.down.to.point.bottomright.curvepath',
	square: 'square',
	'square-dashed-mouse-pointer': 'pointer.arrow.and.square.on.square.dashed',
	'square-x': 'xmark.square',
	'sun-moon': 'circle.lefthalf.filled',
	swords: 'flag.2.crossed',
	table: 'tablecells',
	terminal: 'terminal',
	'text-search': 'text.magnifyingglass',
	'toggle-right': 'switch.2',
	'trash-2': 'trash',
	'triangle-alert': 'exclamationmark.triangle',
	'triangle-exclamation-point': 'exclamationmark.triangle',
	trophy: 'trophy',
	type: 'textformat',
	'undo-2': 'arrow.uturn.backward',
	upload: 'square.and.arrow.up',
	user: 'person',
	users: 'person.2',
	video: 'video',
	'whole-word': 'textformat.characters.dottedunderline',
	wrench: 'wrench.adjustable',
	x: 'xmark',
	zap: 'bolt',
	'zoom-in': 'plus.magnifyingglass',
	'zoom-out': 'minus.magnifyingglass',
};

const cli = '/Applications/SF Symbols.app/Contents/Executables/sfsymbols';
const cacheDir = path.resolve(import.meta.dirname, '../node_modules/.cache/sf-symbols');
const component = path.resolve(import.meta.dirname, '../src/ios/sf-symbol.tsx');
const lucideIcon = /^lucide-react\/icons\/([a-z0-9-]+)$/u;
const prefix = '\0sf-symbol:';
// The templates draw symbols at 100 pt, where text's capitals are about 70 units tall. Every symbol is centered in a
// square this size, so they keep the sizes they have relative to each other, like they do on iOS, and are about as
// big as the Lucide icons they replace.
const box = 90;

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * The regular weight's outline from an SF Symbols SVG template, with a `viewBox` that centers it on the middle of
 * capital letters, where iOS aligns symbols with text.
 */
function symbolPath(template: string) {
	const [, x = 0, y = 0, paths = ''] =
		/<g id="Regular-S" transform="matrix\(1 0 0 1 ([\d.-]+) ([\d.-]+)\)">(.*?)<\/g>/su.exec(template) ?? [];
	const guide = (pattern: RegExp) => Number(pattern.exec(template)?.[1]);
	const left = guide(/id="left-margin-Regular-S"[^>]*x1="([\d.-]+)"/u) - Number(x);
	const right = guide(/id="right-margin-Regular-S"[^>]*x1="([\d.-]+)"/u) - Number(x);
	const capline = guide(/id="Capline-S"[^>]*y1="([\d.-]+)"/u) - Number(y);
	const size = Math.max(box, right - left);
	return {
		viewBox: `${round((left + right - size) / 2)} ${round((capline - size) / 2)} ${size} ${size}`,
		d: [...paths.matchAll(/ d="([^"]+)"/gu)].map(([, d]) => d).join(''),
	};
}

export function sfSymbolsPlugin(): Plugin {
	return {
		name: 'doglog-sf-symbols',
		enforce: 'pre',
		buildStart() {
			const missing = [...new Set(Object.values(symbols))].filter(
				(symbol) => symbol !== null && !existsSync(path.join(cacheDir, `${symbol}.svg`)),
			);
			if (missing.length === 0) {
				return;
			}
			if (!existsSync(cli)) {
				this.error('Install the SF Symbols app from https://developer.apple.com/sf-symbols to build the iOS app');
			}
			mkdirSync(cacheDir, { recursive: true });
			execFileSync(cli, ['export', '--names-file', '-', '--format', 'svg', '--output-dir', cacheDir, '--quiet'], {
				input: missing.join('\n'),
			});
		},
		resolveId(source) {
			const name = lucideIcon.exec(source)?.[1];
			if (name === undefined) {
				return null;
			}
			const symbol = symbols[name];
			if (symbol === undefined) {
				this.error(`Pick an SF Symbol for Lucide's ${name} icon in scripts/sf-symbols.ts, or null to keep it`);
			}
			return symbol === null ? null : `${prefix}${name}`;
		},
		load(id) {
			if (!id.startsWith(prefix)) {
				return null;
			}
			const symbol = symbols[id.slice(prefix.length)]!;
			const { viewBox, d } = symbolPath(readFileSync(path.join(cacheDir, `${symbol}.svg`), 'utf8'));
			return `import { sfSymbol } from ${JSON.stringify(component)};
export default sfSymbol(${JSON.stringify(symbol)}, ${JSON.stringify(viewBox)}, ${JSON.stringify(d)});`;
		},
	};
}
