import {
	colorVars,
	durationVars,
	easeVars,
	radiusVars,
	shadowVars,
	spacingVars,
	typeScaleVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useState } from 'react';
import { fieldBackground, type FieldSize, type FieldView } from '@/widgets/field/geometry';
import type { FieldSeason } from '@/widgets/field/seasons';
import { fieldMargin } from '@/widgets/field/seasons/season';
import type { Bounds } from '@/widgets/field/zoom';

const styles = stylex.create({
	minimap: {
		pointerEvents: 'none',
		position: 'absolute',
		top: spacingVars['--spacing-2'],
		width: '25%',
		overflow: 'hidden',
		containerType: 'size',
		borderRadius: radiusVars['--radius-inner'],
		boxShadow: shadowVars['--shadow-high'],
		transitionProperty: 'opacity',
	},
	left: { left: spacingVars['--spacing-2'] },
	right: { right: spacingVars['--spacing-2'] },
	shown: {
		opacity: 1,
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-entrance'],
	},
	hidden: {
		opacity: 0,
		transitionDuration: `calc(${durationVars['--duration-exit']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-exit'],
	},
	image: { display: 'block', width: '100%', height: '100%' },
	note: {
		pointerEvents: 'none',
		position: 'absolute',
		bottom: spacingVars['--spacing-2'],
		left: '50%',
		maxWidth: `calc(100% - 2 * ${spacingVars['--spacing-2']})`,
		transform: 'translateX(-50%)',
		paddingInline: spacingVars['--spacing-1-5'],
		paddingBlock: spacingVars['--spacing-0-5'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-surface'],
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
		textAlign: 'center',
	},
	outline: {
		position: 'absolute',
		borderWidth: 1.5,
		borderStyle: 'solid',
		borderColor: colorVars['--color-on-dark'],
		backgroundColor: colorVars['--color-overlay-pressed'],
	},
});

/** Width of the field's boundary in meters, drawn without its image */
const boundaryWidth = 0.05;

/**
 * The season's top-down drawing on its background, with its staged game pieces over it when they're shown, in SVG
 * coordinates with blue on the left, or only the field's boundary while there's no image, see the widget-field spec's
 * unavailable field
 */
export function FieldImage({
	size: { length, width },
	image,
	gamePieces,
}: {
	size: FieldSize;
	image: string | undefined;
	gamePieces: string | undefined;
}) {
	const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set());
	const shown = image === undefined ? [] : [image, ...(gamePieces === undefined ? [] : [gamePieces])];
	const done = (url: string) => () => setLoaded((current) => new Set(current).add(url));
	const covered = {
		x: -fieldMargin,
		y: -width - fieldMargin,
		width: length + fieldMargin * 2,
		height: width + fieldMargin * 2,
	};
	return (
		<g data-capture-pending={shown.some((url) => !loaded.has(url)) ? '' : undefined}>
			<rect {...covered} fill={fieldBackground} />
			{image === undefined ? (
				<rect
					x={0}
					y={-width}
					width={length}
					height={width}
					fill="none"
					stroke="rgb(255 255 255 / 0.6)"
					strokeWidth={boundaryWidth}
				/>
			) : (
				shown.map((url) => (
					// oxlint-disable-next-line react/no-unknown-property -- SVG image elements fire load and error events.
					<image key={url} href={url} {...covered} preserveAspectRatio="none" onLoad={done(url)} onError={done(url)} />
				))
			)}
		</g>
	);
}

/** Says a season's field couldn't be downloaded, or read from its extension, over the bottom of the field, see `useSeasonFile()` */
export function UnavailableNote({ season: { name, files } }: { season: FieldSeason }) {
	const note = stylex.props(styles.note);
	return (
		<div className={`${note.className} capture-invisible`} role="status">
			{files ? `Couldn’t load the ${name} field` : `${name} field isn’t available offline`}
		</div>
	);
}

/**
 * Corner radius for the zoomed-in part's outline, concentric with the minimap's corner so they match where they meet.
 * `x` and `y` are the corner's insets from the minimap's sides, as fractions of its size.
 */
function outlineRadius(x: number, y: number): string {
	return `max(2px, var(--radius-inner) - max(${x * 100}cqw, ${y * 100}cqh))`;
}

/**
 * The whole field with the `shown` part outlined, shown while zooming or panning. It's in the top-right corner, or the
 * top-left one while the pointer is on the right, so it doesn't cover what the user is zooming into.
 */
export function Minimap({
	shown,
	visible,
	left,
	field,
	image,
	gamePieces,
}: {
	shown: Bounds;
	visible: boolean;
	left: boolean;
	field: FieldView;
	image: string | undefined;
	gamePieces: string | undefined;
}) {
	const { bounds, aspectRatio, viewBox, transform } = field;
	// The outlined part's insets from each edge, as fractions of the minimap
	const insetLeft = (shown.x - bounds.x) / bounds.width;
	const insetTop = (shown.y - bounds.y) / bounds.height;
	const insetRight = 1 - insetLeft - shown.width / bounds.width;
	const insetBottom = 1 - insetTop - shown.height / bounds.height;

	return (
		<div
			{...stylex.props(styles.minimap, left ? styles.left : styles.right, visible ? styles.shown : styles.hidden)}
			style={{ aspectRatio }}
			aria-hidden
		>
			<svg {...stylex.props(styles.image)} viewBox={viewBox}>
				<g transform={transform}>
					<FieldImage size={field.size} image={image} gamePieces={gamePieces} />
				</g>
			</svg>
			<div
				{...stylex.props(styles.outline)}
				style={{
					left: `${insetLeft * 100}%`,
					top: `${insetTop * 100}%`,
					width: `${(shown.width / bounds.width) * 100}%`,
					height: `${(shown.height / bounds.height) * 100}%`,
					borderTopLeftRadius: outlineRadius(insetLeft, insetTop),
					borderTopRightRadius: outlineRadius(insetRight, insetTop),
					borderBottomRightRadius: outlineRadius(insetRight, insetBottom),
					borderBottomLeftRadius: outlineRadius(insetLeft, insetBottom),
				}}
			/>
		</div>
	);
}
