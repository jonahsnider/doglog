// Both views project their annotations into CSS pixels.
import {
	colorVars,
	radiusVars,
	shadowVars,
	spacingVars,
	typeScaleVars,
	typographyVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { Button } from '@astryxdesign/core/Button';
import {
	type Endpoint,
	type Target,
	type Mark,
	type Project,
	components,
	distance,
	visibleTargets,
} from './measurements';
import type { Choice } from './use-field-tools';
import { type FieldCoordinates, type FieldPoint, toDegrees } from '@/widgets/field/geometry';

const styles = stylex.create({
	layer: { position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' },
	menu: {
		position: 'absolute',
		pointerEvents: 'auto',
		display: 'flex',
		flexDirection: 'column',
		backgroundColor: colorVars['--color-background-popover'],
		borderRadius: radiusVars['--radius-element'],
		boxShadow: shadowVars['--shadow-med'],
		padding: spacingVars['--spacing-1'],
		maxWidth: '100%',
		maxHeight: '100%',
		overflow: 'auto',
	},
	label: {
		whiteSpace: 'pre',
		textAlign: 'center',
		pointerEvents: 'none',
		position: 'absolute',
		maxWidth: '100%',
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		transform: 'translate(-50%, -50%)',
		paddingInline: spacingVars['--spacing-1-5'],
		paddingBlock: spacingVars['--spacing-0-5'],
		borderRadius: radiusVars['--radius-inner'],
		backgroundColor: colorVars['--color-background-popover'],
		boxShadow: shadowVars['--shadow-low'],
		color: colorVars['--color-text-primary'],
		fontFamily: typographyVars['--font-family-code'],
		fontSize: typeScaleVars['--text-supporting-size'],
		fontVariantNumeric: 'tabular-nums',
		lineHeight: '1rem',
	},
	clickable: { pointerEvents: 'auto', cursor: 'pointer' },
});

type Display = { project: Project; three: boolean; coordinates: FieldCoordinates };
const meters = (n: number) => `${n.toFixed(2)} m`;
const signed = (n: number) => (n >= 0.005 ? '+' : '') + meters(Math.abs(n) < 0.005 ? 0 : n);
const xy = ({ x, y }: FieldPoint) => `${x} ${y}`;
const middle = (a: FieldPoint, b: FieldPoint) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function strokePath(stroke: FieldPoint[], project: Project) {
	const points = stroke.flatMap((p) => project({ ...p, z: 0 }) ?? []);
	return points.length > 1 ? `M ${points.map((p) => xy(p)).join(' ')}` : undefined;
}

function Label({ point, text, id }: { point: FieldPoint; text: string; id?: string }) {
	const inset = Math.max(...text.split('\n').map((line) => line.length)) * 4 + 10;
	return (
		<div
			{...stylex.props(styles.label, id !== undefined && styles.clickable)}
			data-mark={id}
			style={{
				left: `clamp(${inset}px, ${point.x}px, 100% - ${inset}px)`,
				top: `clamp(28px, ${point.y}px, 100% - 28px)`,
			}}
		>
			{text}
		</div>
	);
}

function Line({ d, id, dashed = false }: { d: string; id?: string; dashed?: boolean }) {
	return (
		<g fill="none" strokeLinecap="round" strokeLinejoin="round" data-mark={id}>
			<path
				d={d}
				stroke="black"
				strokeOpacity={0.65}
				strokeWidth={dashed ? 3 : 5}
				strokeDasharray={dashed ? '5 5' : undefined}
			/>
			<path d={d} stroke="white" strokeWidth={dashed ? 1.5 : 2.5} strokeDasharray={dashed ? '5 5' : undefined} />
			{id !== undefined && <path d={d} stroke="transparent" strokeWidth={14} pointerEvents="stroke" cursor="pointer" />}
		</g>
	);
}

function measurementLayout(
	{ from, to, tool }: Mark,
	a: FieldPoint,
	b: FieldPoint,
	expanded: boolean,
	{ three, coordinates, project }: Display,
) {
	const { x, y, z, xy: horizontal, length } = components(from, to, coordinates);
	const angle = Math.atan2(y, x);
	const vertical = horizontal < 0.005 && Math.abs(z) >= 0.005;
	let text = tool === 'angle' ? `${toDegrees(angle).toFixed(1)}°` : (vertical ? '↕ ' : '') + meters(length);
	let arc = '',
		guide = '';
	const labels: { point: FieldPoint; text: string }[] = [];

	if (tool === 'angle') {
		const radius = Math.min(horizontal / 2, 1.5);
		const start = project({ ...from, x: from.x + (coordinates === 'center' ? -radius : radius) });
		if (start && horizontal > 0) {
			const r = distance(a, start);
			const end = { x: a.x + ((b.x - a.x) * radius) / horizontal, y: a.y + ((b.y - a.y) * radius) / horizontal };
			guide = `M ${xy(a)} L ${xy(start)}`;
			arc = `M ${xy(start)} A ${r} ${r} 0 0 ${angle > 0 ? 0 : 1} ${xy(end)}`;
		}
	} else if (expanded) {
		const corner = project(three ? { ...to, z: from.z } : { ...from, x: to.x });
		const height = Math.abs(z) >= 0.005;
		// Fall back to one readout when a component label would cover the main one.
		const room = (end: FieldPoint) =>
			corner !== undefined && (Math.abs(end.x - corner.x) > (height ? 270 : 166) || Math.abs(end.y - corner.y) > 68);
		const long = room(a) && room(b);
		if (corner && (three ? height && !vertical : Math.abs(x) >= 0.005 && Math.abs(y) >= 0.005)) {
			guide = `M ${xy(a)} L ${xy(corner)} ${xy(b)}`;
			if (long) {
				labels.push(
					{ point: middle(a, corner), text: three ? `XY ${meters(horizontal)}` : `ΔX ${signed(x)}` },
					{ point: middle(b, corner), text: three ? `ΔZ ${signed(z)}` : `ΔY ${signed(y)}` },
				);
			}
		}
		if (three || labels.length === 0) {
			text += `\nΔX ${signed(x)}  ΔY ${signed(y)}`;
		}
		if (height && (!three || labels.length === 0)) {
			text += `\nXY ${meters(horizontal)}  ΔZ ${signed(z)}`;
		}
	}
	return { text, guide, arc, labels };
}

function Drawing({ mark, id, expanded, ...display }: Display & { mark: Mark; id?: string; expanded: boolean }) {
	const a = display.project(mark.from),
		b = display.project(mark.to);
	if (!a || !b) {
		return null;
	}
	const center = middle(a, b);
	const { text, guide, arc, labels } = measurementLayout(mark, a, b, expanded, display);

	return (
		<>
			<svg {...stylex.props(styles.layer)} width="100%" height="100%" aria-hidden="true">
				{guide && <Line d={guide} dashed id={id} />}
				{arc && <Line d={arc} id={id} />}
				<Line d={`M ${xy(a)} L ${xy(b)}`} id={id} />
				<circle cx={a.x} cy={a.y} r={4} stroke="black" strokeWidth={1.5} fill="white" />
				<circle cx={b.x} cy={b.y} r={4} stroke="black" strokeWidth={1.5} fill="white" />
			</svg>
			{labels.map((label) => (
				<Label key={label.text} {...label} id={id} />
			))}
			<Label point={center} text={text} id={id} />
		</>
	);
}

export function MeasurementOverlay({
	targets,
	marks,
	hover,
	preview,
	choice,
	dismiss,
	strokes,
	draft,
	snap,
	origin,
	...display
}: Display & {
	targets: Target[];
	marks: (Mark & { index: number })[];
	hover?: string;
	preview?: Mark;
	choice?: Choice;
	dismiss: () => void;
	strokes: { id: string; points: FieldPoint[] }[];
	draft: FieldPoint[];
	snap?: Target;
	origin?: Endpoint;
}) {
	const { project } = display;
	const start = origin && project(origin);
	const dots = visibleTargets(targets);
	const expanded = hover ?? String(marks.at(-1)?.index);
	return (
		<div {...stylex.props(styles.layer)}>
			<svg {...stylex.props(styles.layer)} width="100%" height="100%" aria-hidden="true">
				{[...strokes, { id: 'draft', points: draft }].map(({ id, points: stroke }) => {
					const d = strokePath(stroke, project);
					return d !== undefined && <Line key={id} id={id} d={d} />;
				})}
				{dots.map(({ screen, point }) => (
					<circle
						key={point.binding ?? point.name}
						cx={screen.x}
						cy={screen.y}
						r={3}
						stroke="black"
						strokeOpacity={0.8}
						fill="white"
						strokeWidth={1.25}
					/>
				))}
				{start && <circle cx={start.x} cy={start.y} r={5} stroke="black" fill="white" />}
			</svg>
			{marks.map((mark) => (
				<Drawing
					key={mark.index}
					mark={mark}
					id={String(mark.index)}
					expanded={!preview && expanded === String(mark.index)}
					{...display}
				/>
			))}
			{preview && distance(preview.from, preview.to) + Math.abs(preview.from.z - preview.to.z) > 0.0001 && (
				<Drawing mark={preview} expanded {...display} />
			)}
			{snap && !choice && (
				<>
					<svg {...stylex.props(styles.layer)} width="100%" height="100%" aria-hidden="true">
						<circle cx={snap.screen.x} cy={snap.screen.y} r={7} fill="none" stroke="black" strokeWidth={4} />
						<circle cx={snap.screen.x} cy={snap.screen.y} r={7} fill="none" stroke="white" strokeWidth={2} />
					</svg>
					<Label point={{ x: snap.screen.x, y: snap.screen.y - 26 }} text={snap.point.name ?? ''} />
				</>
			)}
			{choice && (
				<div
					data-target-menu=""
					{...stylex.props(styles.menu)}
					style={{
						left: `clamp(0px, ${choice.at.x}px, 100% - 210px)`,
						top: `clamp(0px, ${choice.at.y}px, 100% - 170px)`,
						maxHeight: 'min(170px, 100%)',
					}}
				>
					{choice.targets.map(({ point }) => (
						<Button
							key={point.binding ?? point.name}
							label={point.name ?? ''}
							size="sm"
							variant="ghost"
							onClick={() => {
								dismiss();
								choice.choose(point);
							}}
						>
							{point.name}
						</Button>
					))}
				</div>
			)}
		</div>
	);
}
