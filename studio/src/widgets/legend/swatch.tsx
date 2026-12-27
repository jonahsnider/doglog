import { Popover } from '@astryxdesign/core/Popover';
import { colorVars, radiusVars, sizeVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import * as stylex from '@stylexjs/stylex';
import { effects } from '../../effects.stylex';
import { type RefObject, use, useEffect, useRef, useState } from 'react';
import { WidgetBindingsContext } from '@/entries/drag';
import { chartCount } from '@doglog/dashboards/theme/choices';
import { seriesColor } from '@/widgets/series-color';
import type { LegendItem } from '@/widgets/legend/legend';
import type { WidgetBinding } from '@/widgets/widget-type';

const styles = stylex.create({
	picker: {
		outline: 'none',
		display: 'flex',
		flexDirection: 'column',
		gap: spacingVars['--spacing-1'],
	},
	colors: {
		display: 'grid',
		gridTemplateColumns: 'repeat(3, auto)',
		gap: spacingVars['--spacing-0-5'],
	},
	choice: {
		height: { default: sizeVars['--size-element-sm'], '@media (pointer: coarse)': '2.75rem' },
	},
	color: {
		borderRadius: radiusVars['--radius-full'],
		backgroundColor: { default: 'transparent', ':hover': colorVars['--color-overlay-hover'] },
		boxShadow: { default: null, ':is([aria-pressed=true])': `inset 0 0 0 2px ${colorVars['--color-text-primary']}` },
	},
	fill: (color: string) => ({
		flexShrink: 0,
		width: spacingVars['--spacing-5'],
		height: spacingVars['--spacing-5'],
		borderRadius: radiusVars['--radius-full'],
		backgroundColor: color,
	}),
	swatch: {
		margin: -6,
		outlineOffset: { default: null, ':focus-visible': -2 },
		borderRadius: radiusVars['--radius-full'],
		backgroundColor: 'transparent',
		color: 'inherit',
	},
	dot: (color: string, isHidden: boolean) => ({
		width: spacingVars['--spacing-3'],
		height: spacingVars['--spacing-3'],
		borderWidth: 2,
		borderStyle: 'solid',
		borderColor: color,
		borderRadius: radiusVars['--radius-full'],
		backgroundColor: isHidden ? 'transparent' : color,
	}),
	icon: {
		display: 'flex',
	},
	dimmed: { opacity: effects.dimmedOpacity },
	mutedIcon: { color: colorVars['--color-icon-secondary'] },
	hiddenIcon: { color: colorVars['--color-icon-disabled'] },
});

function ColorPicker({
	binding,
	anchor,
	open,
	onOpenChange,
	onPick,
}: {
	binding: WidgetBinding;
	anchor: RefObject<HTMLButtonElement | null>;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onPick: (color: number | undefined) => void;
}) {
	const picker = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (open) {
			// After the popover shows, since its content stays mounted while it's closed
			const frame = requestAnimationFrame(() => picker.current?.focus());
			return () => cancelAnimationFrame(frame);
		}
		return undefined;
	}, [open]);
	const close = () => {
		onOpenChange(false);
		// Closing returns focus to the swatch, which only keeps it after using the keyboard, so Space plays or pauses after
		// picking with the mouse
		requestAnimationFrame(() => {
			const swatch = anchor.current;
			if (swatch && document.activeElement === swatch && !swatch.matches(':focus-visible')) {
				swatch.blur();
			}
		});
	};
	const pick = (color: number | undefined) => {
		onPick(color);
		close();
	};
	return (
		<Popover
			// Popover's anchor type leaves out the null every ref starts with, unlike Tooltip's
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion
			anchorRef={anchor as RefObject<HTMLElement>}
			isOpen={open}
			onOpenChange={(next) => (next ? onOpenChange(true) : close())}
			label={`${binding.name} color`}
			padding={2}
			// Focusing the picker instead of its first color doesn't show a focus ring after right-clicking, Tab still reaches
			// the colors
			hasAutoFocus={false}
			content={
				<div ref={picker} tabIndex={-1} {...stylex.props(styles.picker)}>
					<ToggleButton
						label="Auto"
						xstyle={styles.choice}
						size="sm"
						isPressed={binding.color === undefined}
						onPressedChange={() => pick(undefined)}
					/>
					<div {...stylex.props(styles.colors)}>
						{Array.from({ length: chartCount }, (_, index) => (
							<ToggleButton
								key={index}
								size="sm"
								isIconOnly
								xstyle={[styles.choice, styles.color]}
								label={`Color ${index + 1}`}
								isPressed={binding.color === index}
								onPressedChange={() => pick(index)}
								icon={<span {...stylex.props(styles.fill(seriesColor(index)))} />}
							/>
						))}
					</div>
				</div>
			}
		/>
	);
}

/** Toggles whether the binding is hidden, right-clicking a colored swatch picks its color */
export function LegendSwatch({ item }: { item: LegendItem }) {
	const { binding } = item;
	const widget = use(WidgetBindingsContext);
	const swatch = useRef<HTMLButtonElement>(null);
	const [pickingColor, setPickingColor] = useState(false);
	// Mounted once it's first opened and kept for its closing animation, since every legend entry has one and a
	// dashboard mounts them all at once
	const [pickerMounted, setPickerMounted] = useState(false);
	return (
		<>
			{/* Hidden bindings show a hollow swatch, unlike dimmed ones that just have no value */}
			<ToggleButton
				ref={swatch}
				size="sm"
				isIconOnly
				xstyle={[styles.swatch, item.icon === undefined && item.dimmed && !binding.hidden && styles.dimmed]}
				label={`${binding.hidden ? 'Show' : 'Hide'} ${binding.name}`}
				isPressed={!binding.hidden}
				data-binding-color={item.icon === undefined ? '' : undefined}
				// Clicking doesn't focus it, so Space plays or pauses instead of toggling it again
				onMouseDown={(event) => event.preventDefault()}
				onPressedChange={() => widget?.toggleHidden(binding.id)}
				// Instead of opening the widget's menu
				// Locked dashboards keep their colors, see the dashboards spec
				onContextMenu={
					item.icon === undefined && widget?.locked !== true
						? (event) => {
								event.preventDefault();
								event.stopPropagation();
								setPickerMounted(true);
								setPickingColor(true);
							}
						: undefined
				}
				icon={
					item.icon === undefined ? (
						<span {...stylex.props(styles.dot(item.color ?? 'currentColor', binding.hidden ?? false))} />
					) : (
						<span {...stylex.props(styles.icon, item.dimmed && styles.mutedIcon, binding.hidden && styles.hiddenIcon)}>
							{item.icon}
						</span>
					)
				}
			/>
			{item.icon === undefined && pickerMounted && (
				<ColorPicker
					binding={binding}
					anchor={swatch}
					open={pickingColor}
					onOpenChange={setPickingColor}
					onPick={(color) => widget?.setColor(binding.id, color)}
				/>
			)}
		</>
	);
}
