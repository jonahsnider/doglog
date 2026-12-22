// The chips over the bottom of the field widget: the cursor position and tool buttons
import { HStack } from '@astryxdesign/core/Layout';
import {
	colorVars,
	durationVars,
	easeVars,
	fontWeightVars,
	radiusVars,
	spacingVars,
	typeScaleVars,
	typographyVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import * as stylex from '@stylexjs/stylex';
import DraftingCompassIcon from 'lucide-react/icons/drafting-compass';
import PencilIcon from 'lucide-react/icons/pencil';
import RulerIcon from 'lucide-react/icons/ruler';
import { type ReactNode, type RefObject, useRef } from 'react';
import { useResizeObserver } from 'usehooks-ts';
import { InlineShortcut } from '@/components/shortcut';
import { TooltipLabel } from '@/components/tooltip-label';
import type { FieldPoint } from '@/widgets/field/geometry';
import type { FieldTool } from '@/widgets/field/pencil';
import { useSceneHintInput } from '@/widgets/use-scene-controls';
import { fieldMarker } from './markers.stylex';

/** Pixels the row needs to show the tools' labels, 24rem, with icon-only tools in narrower fields */
const compactWidth = 384;
const touch = '@media (pointer: coarse)';

const styles = stylex.create({
	// At the bottom of a column over the view, letting pointer events through to it between the chips. Its top padding is
	// the room the 2D field leaves above it, see `useFieldBox()`.
	row: {
		pointerEvents: 'none',
		display: 'flex',
		flexWrap: 'wrap',
		flexShrink: 0,
		marginBlockStart: 'auto',
		paddingTop: spacingVars['--spacing-1'],
		alignItems: 'flex-end',
		columnGap: spacingVars['--spacing-2'],
		rowGap: spacingVars['--spacing-1'],
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
	},
	controls: {
		marginInlineStart: 'auto',
		flexShrink: 0,
		maxWidth: { default: null, [touch]: '100%' },
	},
	// An opaque backing with the controls' corners, so they look over the field like they do on the pane
	chip: {
		pointerEvents: 'auto',
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-surface'],
	},
	tools: { columnGap: { default: spacingVars['--spacing-1'], [touch]: spacingVars['--spacing-2'] } },
	group: {
		display: 'flex',
		alignItems: 'center',
		flexWrap: { default: null, [touch]: 'wrap' },
		justifyContent: { default: null, [touch]: 'flex-end' },
		columnGap: spacingVars['--spacing-2'],
		rowGap: { default: null, [touch]: spacingVars['--spacing-3'] },
	},
	fades: {
		transitionProperty: 'opacity',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	// Hides controls over the field while it isn't hovered or focused, on devices that can hover
	hiddenWhileIdle: {
		opacity: {
			default: null,
			'@media (hover: hover)': {
				default: 0,
				[stylex.when.ancestor(':hover', fieldMarker)]: 1,
				[stylex.when.ancestor(':focus-within', fieldMarker)]: 1,
			},
		},
		transitionDuration: {
			default: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
			'@media (hover: hover)': {
				default: `calc(${durationVars['--duration-exit']} * var(--motion-scale))`,
				[stylex.when.ancestor(':hover', fieldMarker)]: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
				[stylex.when.ancestor(':focus-within', fieldMarker)]:
					`calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
			},
		},
	},
	// Lets the pointer through, so the position keeps following it at the field's corner
	position: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		paddingInline: spacingVars['--spacing-1-5'],
		paddingBlock: spacingVars['--spacing-1'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-surface'],
		whiteSpace: 'nowrap',
	},
	hidden: {
		opacity: 0,
		transitionDuration: `calc(${durationVars['--duration-exit']} * var(--motion-scale))`,
	},
	readout: {
		display: 'grid',
		transitionProperty: 'color',
		transitionDuration: durationVars['--duration-fast'],
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	copied: { color: colorVars['--color-text-primary'] },
	// Both stay rendered so the label keeps the position's width while they cross-fade
	label: {
		gridArea: '1 / 1',
		transitionProperty: 'opacity',
		transitionDuration: durationVars['--duration-fast'],
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	coordinates: {
		fontFamily: typographyVars['--font-family-code'],
		fontVariantNumeric: 'tabular-nums',
		// Reserve room for signed coordinates so moving the cursor doesn't move the controls to another line.
		minInlineSize: '20ch',
	},
	copiedText: {
		textAlign: 'center',
		fontWeight: fontWeightVars['--font-weight-medium'],
	},
	faded: {
		opacity: 0,
	},
});

const tools = [
	{
		tool: 'distance',
		key: 'M',
		label: 'Distance',
		icon: RulerIcon,
		hint: 'Drag or pick two points to measure distance',
	},
	{
		tool: 'angle',
		key: 'A',
		label: 'Angle',
		icon: DraftingCompassIcon,
		hint: 'Drag or pick two points to measure the angle from +X',
	},
	{ tool: 'pencil', key: 'P', label: 'Pencil', icon: PencilIcon, hint: 'Drag to sketch a line on the field' },
] as const;

/**
 * Chips over the bottom of the field, left out of copied images: the cursor position, then the tools and `actions`, and
 * `children`. `angle` shows the angle tool. Controls hide while the field is idle
 * unless `isShown`.
 */
export function Readout({
	ref,
	pointer,
	hovered,
	copied,
	tool,
	onToggle,
	angle = true,
	isShown = false,
	actions,
	children,
}: {
	ref?: RefObject<HTMLDivElement>;
	pointer: FieldPoint | undefined;
	hovered: boolean;
	copied: boolean;
	tool: FieldTool | undefined;
	onToggle: (tool: FieldTool) => void;
	angle?: boolean;
	isShown?: boolean;
	actions?: ReactNode;
	children: ReactNode;
}) {
	const ownRef = useRef<HTMLDivElement>(null!);
	const rowRef = ref ?? ownRef;
	const { width = 0 } = useResizeObserver({ ref: rowRef });
	const row = stylex.props(styles.row);
	return (
		<div ref={rowRef} className={`${row.className} capture-invisible`}>
			<CursorPosition pointer={pointer} hovered={hovered} copied={copied} />
			<div {...stylex.props(styles.group, styles.controls)}>
				<div
					{...stylex.props(
						styles.group,
						styles.tools,
						styles.chip,
						styles.fades,
						tool === undefined && !isShown && styles.hiddenWhileIdle,
					)}
				>
					<ToolButtons
						tool={tool}
						onToggle={onToggle}
						angle={angle}
						compact={width < compactWidth}
						showKeys={useSceneHintInput() === 'pointer-with-keys'}
					/>
					{actions}
				</div>
				<div {...stylex.props(styles.chip, !isShown && [styles.fades, styles.hiddenWhileIdle])}>{children}</div>
			</div>
		</div>
	);
}

function CursorPosition({
	pointer,
	hovered,
	copied,
}: {
	pointer: FieldPoint | undefined;
	hovered: boolean;
	copied: boolean;
}) {
	return (
		<span {...stylex.props(styles.position, styles.fades, (!hovered || !pointer) && !copied && styles.hidden)}>
			<span {...stylex.props(styles.readout, copied && styles.copied)}>
				<span {...stylex.props(styles.label, styles.coordinates, copied && styles.faded)}>
					{pointer && `X ${pointer.x.toFixed(2)} m  Y ${pointer.y.toFixed(2)} m`}
				</span>
				<span {...stylex.props(styles.label, styles.copiedText, !copied && styles.faded)}>Copied</span>
			</span>
			<InlineShortcut hotkey="Mod+C" />
		</span>
	);
}

/** Labeled with their keys, or icons alone when `compact` */
function ToolButtons({
	tool,
	onToggle,
	angle,
	compact,
	showKeys,
}: {
	tool: FieldTool | undefined;
	onToggle: (tool: FieldTool) => void;
	angle: boolean;
	compact: boolean;
	showKeys: boolean;
}) {
	return tools
		.filter((option) => angle || option.tool !== 'angle')
		.map(({ tool: value, key, label, icon: Icon, hint }) => (
			<Tooltip
				key={value}
				content={
					showKeys ? (
						<TooltipLabel
							label={value === 'pencil' ? hint : `${hint}. Hold Shift for 45° steps or Alt to ignore targets.`}
							shortcut={key}
						/>
					) : (
						hint
					)
				}
			>
				<ToggleButton
					label={label}
					size="sm"
					aria-keyshortcuts={key}
					isPressed={tool === value}
					onPressedChange={() => onToggle(value)}
					{...(compact
						? { icon: <Icon />, isIconOnly: true }
						: {
								children: (
									<HStack gap={1} vAlign="center">
										<InlineShortcut hotkey={key} />
										{label}
									</HStack>
								),
							})}
				/>
			</Tooltip>
		));
}
