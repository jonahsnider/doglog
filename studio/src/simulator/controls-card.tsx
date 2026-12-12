// The simulator controls card below the live session's row, see the simulator-controls spec
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import {
	colorVars,
	durationVars,
	easeVars,
	radiusVars,
	sizeVars,
	spacingVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import { useRouter } from '@tanstack/react-router';
import { InlineShortcut } from '@/components/shortcut';
import { TextMorph } from '@/components/text-morph';
import { SectionBody } from '@/entries/section-body';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import PlayIcon from 'lucide-react/icons/play';
import SquareIcon from 'lucide-react/icons/square';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Layout, LayoutContent, LayoutFooter, HStack } from '@astryxdesign/core/Layout';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useRef, useState } from 'react';
import { fade, groups } from 'torph';
import { words } from 'torph/plugins/words';
import { AppActionMenu, type MenuEntry } from '@/components/app-context-menu';
import { connectControls, disconnectControls, setEnabled, simulatorStore } from '@/simulator/connection';
import { keyboardDriving } from '@/simulator/controllers';
import { ModeSelector } from '@/simulator/mode-selector';
import { SimulatorControlsBody } from '@/simulator/controls-body';
import { runningSimulatorStore, stopSimulator } from '@/simulator/start-simulator';
import { modeLabels, type SimulatorView } from '@/simulator/driver-station';
import { updateSimulatorSettings, useSimulatorSettings } from '@/simulator/settings';

const phaseLabels = { auto: 'Auto', delay: 'Delay', teleop: 'Teleop', done: 'Done' } as const;

const statusLabels = {
	connecting: 'Connecting',
	taken: 'Controlled by another app',
	unavailable: "Can't control this simulator",
	disconnected: 'Controls disconnected',
	off: 'Not connected',
} as const;

const styles = stylex.create({
	gameDataHint: { display: 'block', textWrap: 'balance' },
	card: {
		display: 'flex',
		flexDirection: 'column',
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
	driving: {
		borderColor: colorVars['--color-icon-success'],
		boxShadow: 'inset 0 0 0 1px var(--color-icon-success)',
	},
	disclosure: {
		display: 'flex',
		justifyContent: 'center',
		flexShrink: 0,
		width: sizeVars['--size-element-sm'],
		transitionProperty: 'width, margin-inline-end, opacity',
		transitionDuration: `calc(${durationVars['--duration-medium-min']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-move'],
	},
	hidden: {
		width: 0,
		marginInlineEnd: `calc(-1 * ${spacingVars['--spacing-1-5']})`,
		opacity: 0,
	},
	chevron: {
		transitionProperty: 'transform',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	open: { transform: 'rotate(90deg)' },
	section: { paddingTop: spacingVars['--spacing-2'] },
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

/** The summary replaces the controls when collapsed. During practice the phase can differ from the selected mode. */
function StatusLine({ view }: { view: SimulatorView }) {
	const connected = view.status === 'connected';
	const label = connected ? (view.robot.enabled ? 'Enabled' : 'Disabled') : statusLabels[view.status];
	let dot: 'success' | 'neutral' | 'warning' = 'neutral';
	if (connected && view.robot.enabled) {
		dot = 'success';
	} else if (!connected && view.status !== 'connecting') {
		dot = 'warning';
	}
	const { phase, matchTime } = view.robot;
	const detail = phase === undefined ? modeLabels[view.version][view.mode] : `${phaseLabels[phase]} ${matchTime}s`;
	return (
		<>
			<StatusDot variant={dot} label={label} />
			<span {...stylex.props(styles.state)}>
				<TextMorph as="span" plugins={connected ? undefined : [words(), groups(), fade()]}>
					{label}
				</TextMorph>
				{connected && <span {...stylex.props(styles.secondary)}>{detail}</span>}
			</span>
		</>
	);
}

function actionLabel(view: SimulatorView): string {
	// A match can still be running while the robot is disabled between phases.
	if (view.mode === 'practice') {
		return view.enabled ? 'Stop match' : 'Start match';
	}
	return view.enabled ? 'Disable' : 'Enable';
}

function toggleCollapsed(): void {
	updateSimulatorSettings(({ collapsed }) => ({ collapsed: !collapsed }));
}

function ControlsMenu({ view, message }: { view: SimulatorView; message: string }) {
	const router = useRouter();
	const [gameData, setGameData] = useState<string>();
	const simulatorProcess = useSelector(runningSimulatorStore);
	const menuItems: MenuEntry[] = [
		view.status === 'connected' || view.status === 'connecting'
			? { label: 'Disconnect controls', onSelect: disconnectControls }
			: { label: 'Connect controls', onSelect: connectControls },
		...(simulatorProcess === undefined
			? []
			: [{ label: 'Stop simulator', destructive: true, onSelect: stopSimulator } satisfies MenuEntry]),
		'separator',
		{ label: 'Game data…', onSelect: () => setGameData(message) },
		{ label: 'Simulator settings', onSelect: () => void router.navigate({ to: '/settings', hash: 'simulator' }) },
	];
	const close = () => setGameData(undefined);
	return (
		<>
			<AppActionMenu items={() => menuItems} label="Simulator controls" menuWidth={220} />
			<Dialog isOpen={gameData !== undefined} onOpenChange={close} purpose="form" width={400}>
				<form
					onSubmit={(event) => {
						event.preventDefault();
						if (gameData !== undefined) {
							updateSimulatorSettings({ gameData });
							close();
						}
					}}
				>
					<Layout
						height="auto"
						header={
							<DialogHeader
								title="Game data"
								subtitle={
									<span {...stylex.props(styles.gameDataHint)}>Optional game-specific message from the field.</span>
								}
								onOpenChange={close}
							/>
						}
						content={
							<LayoutContent>
								<TextInput
									label="Game data"
									isLabelHidden
									hasAutoFocus
									width="100%"
									autoComplete="off"
									hasSpellCheck={false}
									value={gameData ?? ''}
									onChange={setGameData}
								/>
							</LayoutContent>
						}
						footer={
							<LayoutFooter>
								<HStack gap={2} hAlign="end">
									<Button label="Cancel" variant="ghost" onClick={close} />
									<Button type="submit" label="Save" variant="primary" />
								</HStack>
							</LayoutFooter>
						}
					/>
				</form>
			</Dialog>
		</>
	);
}

export function SimulatorControlsCard() {
	const view = useSelector(simulatorStore);
	const settings = useSimulatorSettings();
	const cardRef = useRef<HTMLDivElement>(null);
	const hasKeyboard = settings.controllers.some((controller) => controller.type === 'keyboard');
	const driving = useSelector(keyboardDriving) && hasKeyboard;
	const { collapsed } = settings;

	const connected = view.status === 'connected';
	const expandable = ['connected', 'taken', 'unavailable'].includes(view.status);
	const expanded = connected && !collapsed;
	const action = actionLabel(view);

	return (
		// Focus the group after enabling so Space cannot activate the button again.
		<div
			ref={cardRef}
			tabIndex={-1}
			role="group"
			aria-label="Simulator controls"
			onKeyDownCapture={(event) => {
				if (
					event.target === event.currentTarget &&
					expanded &&
					event.key === 'Enter' &&
					!event.nativeEvent.isComposing
				) {
					event.preventDefault();
					event.stopPropagation();
					if (!event.repeat) {
						setEnabled(!view.enabled);
					}
				}
			}}
			{...stylex.props(styles.card, driving && collapsed && styles.driving)}
		>
			<div {...stylex.props(styles.header)}>
				<div inert={!expandable} {...stylex.props(styles.disclosure, !expandable && styles.hidden)}>
					<IconButton
						size="sm"
						variant="ghost"
						label={collapsed ? 'Expand simulator controls' : 'Collapse simulator controls'}
						aria-expanded={!collapsed}
						icon={<ChevronRightIcon {...stylex.props(styles.chevron, !collapsed && styles.open)} />}
						onClick={toggleCollapsed}
					/>
				</div>
				{expanded ? <ModeSelector view={view} /> : <StatusLine view={view} />}
				<ControlsMenu view={view} message={settings.gameData} />
			</div>
			<SectionBody open={expandable && !collapsed}>
				{connected && (
					<div {...stylex.props(styles.section)}>
						<Button
							width="100%"
							size="lg"
							variant={view.enabled ? 'primary' : 'secondary'}
							icon={view.enabled ? <SquareIcon fill="currentColor" /> : <PlayIcon fill="currentColor" />}
							label={action}
							aria-keyshortcuts="Enter"
							endContent={<InlineShortcut hotkey="Enter" />}
							onClick={() => {
								// Clicking a button doesn't focus it in every browser.
								cardRef.current?.focus();
								setEnabled(!view.enabled);
							}}
						>
							<TextMorph as="span">{action}</TextMorph>
						</Button>
					</div>
				)}
				<SectionBody open={connected && view.robot.phase !== undefined}>
					<div {...stylex.props(styles.header, styles.section)}>
						<StatusLine view={view} />
					</div>
				</SectionBody>
				<SimulatorControlsBody view={view} />
			</SectionBody>
		</div>
	);
}
