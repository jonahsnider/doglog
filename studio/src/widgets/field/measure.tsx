import { FadingScrollArea } from '@/components/fading-scroll-area';
import { SnapDots } from './snap-dots';
import { Details } from './measurement-details';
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
import { type Endpoint, type Target, type Mark, type Project, components, meters, distance } from './measurements';
import type { Choice } from './use-field-tools';
import { type FieldCoordinates, type FieldPoint, toDegrees } from '@/widgets/field/geometry';

const styles = stylex.create({
	layer: { position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' },
	menu: {
		position: 'absolute',
		pointerEvents: 'auto',
		backgroundColor: colorVars['--color-background-popover'],
		borderRadius: radiusVars['--radius-element'],
		boxShadow: shadowVars['--shadow-med'],
		maxWidth: '100%',
		maxHeight: '100%',
	},
	menuItems: { display: 'flex', flexDirection: 'column', padding: spacingVars['--spacing-1'] },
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
const xy = ({ x, y }: FieldPoint) => `${x} ${y}`;
const middle = (a: FieldPoint, b: FieldPoint) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function strokePath(stroke: FieldPoint[], project: Project) {
	const points = stroke.flatMap((p) => project({ ...p, z: 0 }) ?? []);
	return points.length > 1 ? `M ${points.map((p) => xy(p)).join(' ')}` : undefined;
}

function Label({ point, text, id }: { point: FieldPoint; text: string; id?: string }) {
	const inset = text.length * 4 + 10;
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

function Line({
	d,
	id,
	dashed = false,
	highlight = false,
}: {
	highlight?: boolean;
	d: string;
	id?: string;
	dashed?: boolean;
}) {
	return (
		<g fill="none" strokeLinecap="round" strokeLinejoin="round" data-mark={id}>
			<path
				d={d}
				stroke="black"
				strokeOpacity={0.65}
				strokeWidth={dashed ? 3 : highlight ? 8 : 5}
				strokeDasharray={dashed ? '5 5' : undefined}
			/>
			<path
				d={d}
				stroke="white"
				strokeWidth={dashed ? 1.5 : highlight ? 4 : 2.5}
				strokeDasharray={dashed ? '5 5' : undefined}
			/>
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
	const text = tool === 'angle' ? `${toDegrees(angle).toFixed(1)}°` : (vertical ? '↕ ' : '') + meters(length);
	let arc = '',
		guide = '';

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
		if (corner && (three ? height && !vertical : Math.abs(x) >= 0.005 && Math.abs(y) >= 0.005)) {
			guide = `M ${xy(a)} L ${xy(corner)} ${xy(b)}`;
		}
	}
	return { text, guide, arc };
}

function Drawing({
	mark,
	id,
	expanded,
	selected = false,
	...display
}: Display & { mark: Mark; id?: string; expanded: boolean; selected?: boolean }) {
	const a = display.project(mark.from),
		b = display.project(mark.to);
	if (!a || !b) {
		return null;
	}
	const center = middle(a, b);
	const dx = b.x - a.x,
		dy = b.y - a.y;
	const size = Math.hypot(dx, dy);
	const offset = ((dx < 0 ? -1 : 1) * (17 + (Math.abs(dy) / (size || 1)) * 19)) / (size || 1);
	const label = { x: center.x + dy * offset, y: center.y - (size ? dx * offset : 20) };
	const { text, guide, arc } = measurementLayout(mark, a, b, expanded, display);

	return (
		<>
			<svg {...stylex.props(styles.layer)} width="100%" height="100%" aria-hidden="true">
				{guide && <Line d={guide} dashed id={id} />}
				{arc && <Line d={arc} id={id} />}
				<Line d={`M ${xy(a)} L ${xy(b)}`} highlight={selected || expanded} id={id} />
				<circle cx={a.x} cy={a.y} r={selected ? 6 : 4} stroke="black" strokeWidth={1.5} fill="white" />
				<circle cx={b.x} cy={b.y} r={selected ? 6 : 4} stroke="black" strokeWidth={1.5} fill="white" />
			</svg>
			<Label point={label} text={text} id={id} />
		</>
	);
}

export function MeasurementOverlay({
	targets,
	marks,
	hover,
	selected,
	onDelete,
	preview: draftMark,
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
	selected?: string;
	onDelete: () => void;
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
	const preview =
		draftMark && distance(draftMark.from, draftMark.to) + Math.abs(draftMark.from.z - draftMark.to.z) > 0.0001
			? draftMark
			: undefined;
	const expanded = selected ?? hover;
	const detail = preview ?? marks.find((mark) => String(mark.index) === expanded);
	return (
		<div {...stylex.props(styles.layer)}>
			<svg {...stylex.props(styles.layer)} width="100%" height="100%" aria-hidden="true">
				{[...strokes, { id: 'draft', points: draft }].map(({ id, points: stroke }) => {
					const d = strokePath(stroke, project);
					return (
						d !== undefined && (
							<Line key={id} id={id === 'draft' ? undefined : id} highlight={id === hover || id === selected} d={d} />
						)
					);
				})}
				<SnapDots targets={targets} />
				{start && <circle cx={start.x} cy={start.y} r={5} stroke="black" fill="white" />}
			</svg>
			{marks.map((mark) => (
				<Drawing
					key={mark.index}
					mark={mark}
					id={String(mark.index)}
					expanded={!preview && expanded === String(mark.index)}
					selected={selected === String(mark.index)}
					{...display}
				/>
			))}
			{preview && <Drawing mark={preview} expanded {...display} />}
			<Details
				key={selected}
				mark={detail}
				coordinates={display.coordinates}
				onDelete={selected === undefined || preview ? undefined : onDelete}
			/>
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
				<FadingScrollArea
					label="Measurement targets"
					data-annotation-control=""
					xstyle={styles.menu}
					contentStyle={styles.menuItems}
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
				</FadingScrollArea>
			)}
		</div>
	);
}
