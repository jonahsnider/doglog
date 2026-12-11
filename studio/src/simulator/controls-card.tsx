// The simulator controls card below the live session's row, see the simulator-controls spec
import { IconButton } from '@astryxdesign/core/IconButton';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { colorVars, radiusVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { getHotkeyManager } from '@tanstack/react-hotkeys';
import { useSelector } from '@tanstack/react-store';
import { useRouter } from '@tanstack/react-router';
import ChevronDownIcon from 'lucide-react/icons/chevron-down';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import { useEffect, useRef, useState } from 'react';
import { AppActionMenu, type MenuEntry } from '@/components/app-context-menu';
import { connectControls, disconnectControls, setEnabled, simulatorStore } from '@/simulator/connection';
import { pressKey, releaseKey, setKeyboardDriving } from '@/simulator/controllers';
import { SimulatorControlsBody } from '@/simulator/controls-body';
import { runningSimulatorStore, stopSimulator } from '@/simulator/start-simulator';
import { modeLabels, type SimulatorView } from '@/simulator/driver-station';
import { reservedKeys } from '@/simulator/inputs';
import { simulatorSettingsStore, updateSimulatorSettings, useSimulatorSettings } from '@/simulator/settings';

const phaseLabels = { auto: 'Auto', delay: 'Delay', teleop: 'Teleop', done: 'Done' } as const;

const statusLabels = {
	connecting: 'Connecting',
	taken: 'Another app is controlling the simulator',
	unavailable: "Can't control this simulator",
	disconnected: 'Controls disconnected',
	off: 'Not connected',
} as const;

const styles = stylex.create({
	card: {
		display: 'flex',
		flexDirection: 'column',
		gap: spacingVars['--spacing-2'],
		marginBlock: spacingVars['--spacing-1'],
		padding: spacingVars['--spacing-2'],
		borderColor: {
			default: colorVars['--color-border'],
			':focus-within': colorVars['--color-border-emphasized'],
		},
		borderRadius: radiusVars['--radius-element'],
		borderStyle: 'solid',
		borderWidth: 1,
		outline: 'none',
		backgroundColor: colorVars['--color-background-card'],
	},
	collapsed: {
		paddingBlock: spacingVars['--spacing-1'],
	},
	header: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		minWidth: 0,
	},
	state: {
		display: 'flex',
		flex: 1,
		alignItems: 'baseline',
		gap: spacingVars['--spacing-1-5'],
		minWidth: 0,
		overflow: 'hidden',
		fontWeight: 500,
		whiteSpace: 'nowrap',
	},
	secondary: {
		overflow: 'hidden',
		color: colorVars['--color-text-secondary'],
		fontWeight: 400,
		fontVariantNumeric: 'tabular-nums',
		textOverflow: 'ellipsis',
	},
});

/** The status line, ex. "Enabled Teleop" or "Enabled Auto 12" in a practice match */
function stateLine(view: SimulatorView): { label: string; detail: string } {
	if (view.status !== 'connected') {
		return { label: statusLabels[view.status], detail: '' };
	}
	if (view.mode === 'practice' && view.robot.phase !== undefined) {
		const time = view.robot.matchTime >= 0 ? ` ${view.robot.matchTime}` : '';
		return { label: view.robot.enabled ? 'Enabled' : 'Disabled', detail: `${phaseLabels[view.robot.phase]}${time}` };
	}
	return { label: view.enabled ? 'Enabled' : 'Disabled', detail: modeLabels[view.version][view.mode] };
}

function toggleCollapsed(): void {
	updateSimulatorSettings(({ collapsed }) => ({ collapsed: !collapsed }));
}

/** `KeyboardEvent.code`s bound on any keyboard controller */
function boundKeys(): Set<string> {
	return new Set(
		simulatorSettingsStore
			.get()
			.controllers.flatMap((controller) => (controller.type === 'keyboard' ? Object.values(controller.bindings) : [])),
	);
}

/**
 * Tracks focus in the card, and while the keyboard drives, sends its keys to the robot and pauses Studio's shortcuts,
 * see the spec's when the keyboard drives
 */
function useKeyboardDriving(card: React.RefObject<HTMLDivElement | null>, view: SimulatorView, canDrive: boolean) {
	const [focused, setFocused] = useState(false);
	const [typing, setTyping] = useState(false);
	const connected = view.status === 'connected';
	const driving = connected && focused && !typing && view.enabled && canDrive;

	useEffect(() => {
		setKeyboardDriving(driving);
		const release = driving ? getHotkeyManager().activateScope('simulator', { exclusive: true }) : undefined;
		return () => {
			release?.();
			setKeyboardDriving(false);
		};
	}, [driving]);

	useEffect(() => {
		// The card is rendered with its ref
		const element = card.current!;
		const followFocus = () => {
			const active = document.activeElement;
			setFocused(element.contains(active));
			setTyping(element.contains(active) && active instanceof HTMLInputElement);
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (!connected || document.activeElement instanceof HTMLInputElement) {
				return;
			}
			if (event.key === 'Escape') {
				event.preventDefault();
				if (document.activeElement instanceof HTMLElement) {
					document.activeElement.blur();
				}
			} else if (event.code === 'Enter' || event.code === 'NumpadEnter') {
				// Disables, like the Driver Station, even on the Enable button
				event.preventDefault();
				event.stopPropagation();
				setEnabled(false);
			} else if (driving && !reservedKeys.has(event.code) && boundKeys().has(event.code)) {
				// Keeps focused controls, ex. the modes, from acting on the key
				event.preventDefault();
				event.stopPropagation();
				pressKey(event.code);
			}
		};
		const onKeyUp = (event: KeyboardEvent) => {
			releaseKey(event.code);
			if (driving && boundKeys().has(event.code)) {
				// Buttons are pressed when Space is released
				event.preventDefault();
				event.stopPropagation();
			}
		};
		// Focus moving inside the card fires focusout before focusin, so it's read once focus has moved
		const onFocusOut = () => {
			requestAnimationFrame(followFocus);
		};
		element.addEventListener('keydown', onKeyDown, true);
		element.addEventListener('keyup', onKeyUp, true);
		element.addEventListener('focusin', followFocus);
		element.addEventListener('focusout', onFocusOut);
		return () => {
			element.removeEventListener('keydown', onKeyDown, true);
			element.removeEventListener('keyup', onKeyUp, true);
			element.removeEventListener('focusin', followFocus);
			element.removeEventListener('focusout', onFocusOut);
		};
	}, [card, connected, driving]);

	return { driving, focused };
}

export function SimulatorControlsCard() {
	const view = useSelector(simulatorStore);
	const settings = useSimulatorSettings();
	const router = useRouter();
	const simulatorProcess = useSelector(runningSimulatorStore);
	const cardRef = useRef<HTMLDivElement>(null);
	const hasKeyboard = settings.controllers.some((controller) => controller.type === 'keyboard');
	const { driving, focused } = useKeyboardDriving(cardRef, view, hasKeyboard);
	const { collapsed } = settings;

	const menuItems: MenuEntry[] = [
		view.status === 'connected' || view.status === 'connecting'
			? { label: 'Disconnect controls', onSelect: disconnectControls }
			: { label: 'Connect controls', onSelect: connectControls },
		...(simulatorProcess === undefined
			? []
			: [{ label: 'Stop simulator', destructive: true, onSelect: stopSimulator } satisfies MenuEntry]),
		'separator',
		{ label: 'Simulator settings', onSelect: () => void router.navigate({ to: '/settings', hash: 'simulator' }) },
	];
	const { label, detail } = stateLine(view);
	let dot: 'success' | 'neutral' | 'warning' = 'warning';
	if (view.status === 'connected') {
		dot = view.robot.enabled ? 'success' : 'neutral';
	} else if (view.status === 'connecting') {
		dot = 'neutral';
	}

	return (
		// Focusable, so clicking its empty space lets the keyboard drive
		<div
			ref={cardRef}
			tabIndex={-1}
			role="group"
			aria-label="Simulator controls"
			{...stylex.props(styles.card, collapsed && styles.collapsed)}
		>
			<div {...stylex.props(styles.header)}>
				<IconButton
					size="sm"
					variant="ghost"
					label={collapsed ? 'Expand simulator controls' : 'Collapse simulator controls'}
					icon={collapsed ? <ChevronRightIcon /> : <ChevronDownIcon />}
					onClick={toggleCollapsed}
				/>
				<StatusDot variant={dot} label={label} />
				<span {...stylex.props(styles.state)}>
					{label}
					{detail !== '' && <span {...stylex.props(styles.secondary)}>{detail}</span>}
				</span>
				<AppActionMenu items={() => menuItems} label="Simulator controls" menuWidth={220} />
			</div>
			{!collapsed && <SimulatorControlsBody view={view} driving={driving} focused={focused} />}
		</div>
	);
}
