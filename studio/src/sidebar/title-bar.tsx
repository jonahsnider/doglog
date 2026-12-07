import { useRouter } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import ArrowLeftIcon from 'lucide-react/icons/arrow-left';
import ArrowRightIcon from 'lucide-react/icons/arrow-right';
import PanelLeftIcon from 'lucide-react/icons/panel-left';
import { IconButton, type IconButtonProps } from '@astryxdesign/core/IconButton';
import { fontWeightVars, spacingVars, typeScaleVars, typographyVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import type { ReactNode } from 'react';
import { shortcuts } from '@/commands/commands';
import { goInHistory, type HistoryStep, useCanGoInHistory } from '@/commands/history';
import { TooltipLabel } from '@/components/tooltip-label';
import { dragRegion, useTitleBarOverlay, useTrafficLights } from '@/desktop/title-bar';
import { sidebarAnimationStore } from '@/sidebar/sidebar';

const styles = stylex.create({
	// As far from the icons as they are from each other, since they have padding around them. Kept at its full width, so
	// it's clipped instead of truncated while it shrinks away.
	name: {
		display: 'block',
		width: 'max-content',
		marginInline: spacingVars['--spacing-1-5'],
		fontFamily: typographyVars['--font-family-heading'],
		fontSize: typeScaleVars['--text-label-size'],
		fontWeight: fontWeightVars['--font-weight-semibold'],
		whiteSpace: 'nowrap',
	},
	nameClip: { minWidth: 0, overflow: 'hidden' },
	nameCell: { minWidth: 0 },
});

function TitleBarButton({
	label,
	tooltip,
	icon,
	...props
}: Omit<IconButtonProps, 'variant' | 'size' | 'tooltip'> & { tooltip: ReactNode }) {
	return (
		<Tooltip content={tooltip} placement="below">
			<IconButton label={label} icon={icon} variant="ghost" size="sm" {...props} />
		</Tooltip>
	);
}

function HistoryButton({ step }: { step: HistoryStep }) {
	const router = useRouter();
	const label = step === -1 ? 'Back' : 'Forward';
	return (
		<TitleBarButton
			label={label}
			tooltip={<TooltipLabel label={label} shortcut={step === -1 ? shortcuts.back : shortcuts.forward} />}
			isDisabled={!useCanGoInHistory(step)}
			icon={step === -1 ? <ArrowLeftIcon /> : <ArrowRightIcon />}
			onClick={() => goInHistory(router, step)}
		/>
	);
}

/**
 * The app's name, which fades with the sidebar's labels, see `index.css`. Beside the traffic lights it's covered by
 * Back and Forward instead while `hidden`, which move over to the toggle, see `app-sidebar.css`.
 */
function AppName({ shrinks, hidden }: { shrinks: boolean; hidden: boolean }) {
	return (
		<span data-title-bar-name="" aria-hidden={hidden || undefined} {...stylex.props(styles.nameCell)}>
			<span {...stylex.props(styles.nameClip)}>
				<span {...stylex.props(styles.name)} data-sidebar-label={shrinks ? undefined : ''}>
					DogLog Studio
				</span>
			</span>
		</span>
	);
}

/**
 * The sidebar toggle at the top of the sidebar, beside the macOS traffic lights, then the app's name and the desktop app's
 * Back and Forward when there's room.
 * It's kept outside the sidebar so the toggle isn't clipped by the collapsed rail, since the traffic lights are wider than it.
 * Then it's over the top left of the main area without the app's name, see `useTitleBarOverlay()`.
 */
export function TitleBar({
	collapsed,
	iconOnly,
	onToggle,
}: {
	collapsed: boolean;
	/** Whether the sidebar is only showing icons, unlike when it's peeking */
	iconOnly: boolean;
	onToggle: () => void;
}) {
	const trafficLights = useTrafficLights();
	const overlay = useTitleBarOverlay();
	const animating = useSelector(sidebarAnimationStore) !== undefined;
	const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
	const showName = !iconOnly || trafficLights || animating;
	return (
		<div
			{...dragRegion}
			// Uncovered by the peeking sidebar's edge as it slides, like the rest of it, see `index.css`
			data-peek-clip={overlay ? undefined : ''}
			data-title-bar=""
			data-overlay={overlay ? '' : undefined}
			data-traffic-lights={trafficLights ? '' : undefined}
			data-icon-only={iconOnly && !overlay ? '' : undefined}
			data-peek={collapsed && !iconOnly ? '' : undefined}
		>
			<TitleBarButton
				label={label}
				tooltip={<TooltipLabel label={label} shortcut={shortcuts.toggleSidebar} />}
				aria-expanded={!collapsed}
				icon={<PanelLeftIcon />}
				onClick={onToggle}
			/>
			{showName && <AppName shrinks={trafficLights} hidden={overlay} />}
			{/* The web app has the browser's */}
			{STUDIO_DESKTOP && showName && (
				<>
					<HistoryButton step={-1} />
					<HistoryButton step={1} />
				</>
			)}
		</div>
	);
}
