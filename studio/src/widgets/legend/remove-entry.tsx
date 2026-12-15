import { IconButton } from '@astryxdesign/core/IconButton';
import { colorVars, durationVars, easeVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import XIcon from 'lucide-react/icons/x';
import { use } from 'react';
import { bindingLabel } from '@doglog/dashboards/widgets/bindings';
import { WidgetBindingsContext } from '@/entries/drag';
import type { WidgetBinding } from '@/widgets/widget-type';
import { legendEntryMarker } from './markers.stylex';

// Only observe the entry while its button is visible. The initial resize notification runs before paint.
function positionRemoveButton(button: HTMLButtonElement | null) {
	const entry = button?.closest('li');
	const viewport = entry?.closest('td, [data-scroll-fade]') ?? entry?.parentElement;
	if (!button || !entry || !viewport) {
		return undefined;
	}
	let observer: ResizeObserver | undefined;
	const measure = () => {
		const rect = entry.getBoundingClientRect();
		const next = entry.nextElementSibling?.getBoundingClientRect();
		// A following entry on this row leaves only half the gap free beside its swatch.
		const lastOnRow = !next || next.top >= rect.bottom;
		button.toggleAttribute(
			'data-after',
			lastOnRow && viewport.getBoundingClientRect().right - rect.right >= button.offsetWidth,
		);
	};
	const update = () => {
		if (entry.matches(':hover') || button.matches(':focus-visible')) {
			if (!observer) {
				observer = new ResizeObserver(measure);
				observer.observe(entry);
				observer.observe(viewport);
			}
		} else {
			observer?.disconnect();
			observer = undefined;
		}
	};
	entry.addEventListener('pointerenter', update);
	entry.addEventListener('pointerleave', update);
	button.addEventListener('focus', update);
	button.addEventListener('blur', update);
	update();
	return () => {
		observer?.disconnect();
		entry.removeEventListener('pointerenter', update);
		entry.removeEventListener('pointerleave', update);
		button.removeEventListener('focus', update);
		button.removeEventListener('blur', update);
	};
}

const styles = stylex.create({
	button: {
		width: 18,
		height: 18,
		minWidth: 18,
		padding: 0,
		flexShrink: 0,
		color: { default: colorVars['--color-text-secondary'], ':hover': colorVars['--color-text-primary'] },
	},
	band: { height: 16, marginInlineStart: -6 },
	compact: { marginInlineStart: -6, marginInlineEnd: -6 },
	// Keep the button out of the flex layout. Slide it past the name when the row has room.
	overlay: {
		position: 'relative',
		marginInlineStart: -18,
		marginInlineEnd: -6,
		backgroundColor: colorVars['--color-background-surface'],
		backgroundImage: {
			default: null,
			':hover': `linear-gradient(${colorVars['--color-overlay-hover']}, ${colorVars['--color-overlay-hover']})`,
		},
		translate: { default: null, ':is([data-after])': '12px' },
		boxShadow: { default: `-5px 0 5px ${colorVars['--color-background-surface']}`, ':is([data-after])': 'none' },
	},
	reveal: {
		transitionDuration: `calc(${durationVars['--duration-exit']} * var(--motion-scale))`,
		transitionTimingFunction: {
			default: easeVars['--ease-exit'],
			[stylex.when.ancestor(':hover', legendEntryMarker)]: easeVars['--ease-standard'],
			':focus-visible': easeVars['--ease-standard'],
		},
		opacity: { default: 0, [stylex.when.ancestor(':hover', legendEntryMarker)]: 1, ':focus-visible': 1 },
		pointerEvents: {
			default: 'none',
			[stylex.when.ancestor(':hover', legendEntryMarker)]: 'auto',
			':focus-visible': 'auto',
		},
	},
});

export function RemoveEntry({
	binding,
	layout,
}: {
	binding: WidgetBinding;
	layout: 'band' | 'inline' | 'compact' | 'overlay';
}) {
	const widget = use(WidgetBindingsContext);
	if (!widget || widget.locked || import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1') {
		return null;
	}
	return (
		<IconButton
			ref={layout === 'overlay' && !widget.editing ? positionRemoveButton : undefined}
			className="capture-hidden"
			variant="ghost"
			size="sm"
			icon={<XIcon size={14} />}
			label={`Remove ${bindingLabel(binding)}`}
			xstyle={[
				styles.button,
				layout === 'band' && styles.band,
				layout === 'compact' && styles.compact,
				layout === 'overlay' && (widget.editing ? styles.compact : styles.overlay),
				!widget.editing && styles.reveal,
			]}
			onMouseDown={(event) => event.preventDefault()}
			onClick={() => widget.remove(binding.id)}
		/>
	);
}
