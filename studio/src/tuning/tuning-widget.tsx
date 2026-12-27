import { useSuggestions } from './suggestions';
import { Notes } from './notes';
import { useTuningEdits, without, stage } from './use-tuning-edits';
import { HStack } from '@astryxdesign/core/Layout';
import { Button } from '@astryxdesign/core/Button';
import { Spinner } from '@astryxdesign/core/Spinner';
import { colorVars, spacingVars, textSizeVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useHotkey } from '@tanstack/react-hotkeys';
import { useTuningHistory } from './history';
import { Recommendations, TuningActions } from './tuning-actions';
import SlidersHorizontalIcon from 'lucide-react/icons/sliders-horizontal';
import { type ReactNode, use, useRef, useState } from 'react';
import { FadingScrollArea } from '@/components/fading-scroll-area';
import { InlineShortcut } from '@/components/shortcut';
import { toastManager } from '@/components/toast';
import { useDataVersion, useEntries } from '@/data/data-store';
import { remoteId } from '@/relay/state';
import type { LiveStatus } from '@/data/live-source';
import { useSource } from '@/data/source';
import { WidgetBindingsContext } from '@/entries/drag';
import { DashboardIdContext } from '@/dashboards/panes';
import { startEditing } from '@/entries/editing';
import { applyTunables, appliedValues, committedDraft, parseDraft, sameTunableValue } from '@/tuning/tunables';
import { ArrayTunable } from '@/tuning/array-tunable';
import { listSections, tuningBindings } from '@/tuning/sections';
import { type Editing, ScalarRow, ScalarHeader } from '@/tuning/tunable-rows';
import { TuningSection } from '@/tuning/tuning-section';
import { NoEntries, WidgetEmpty, WidgetLoading } from '@/widgets/widget-empty';
import type { WidgetProps } from '@/widgets/widget-type';

const applyShortcut = 'Mod+Enter';

const styles = stylex.create({
	panel: { display: 'flex', flexDirection: 'column', height: '100%', outline: 'none' },
	values: {
		flex: 1,
		minHeight: 0,
	},
	valueRows: {
		paddingInline: spacingVars['--spacing-1-5'],
		paddingBottom: spacingVars['--spacing-2'],
	},
	footer: {
		flexShrink: 0,
		paddingBlock: spacingVars['--spacing-2'],
		paddingInline: spacingVars['--spacing-3'],
	},
	status: {
		flex: 1,
		fontSize: textSizeVars['--font-size-sm'],
		fontVariantNumeric: 'tabular-nums',
		color: colorVars['--color-text-secondary'],
	},
});

function showApplyError(error: unknown): void {
	toastManager.add({
		type: 'error',
		title: 'Couldn’t apply changes',
		description: error instanceof Error ? error.message : String(error),
	});
}

/**
 * Tunes the robot's tunable values bound to it, grouped by table, applying staged changes together. Once the live
 * session has connected, its values stay editable while it's reconnecting or disconnected, and are applied once it's
 * connected again.
 */
export function TuningWidget({ bindings, layout }: WidgetProps) {
	const source = useSource();
	// Until the live session first connects, there's nothing to tune
	if (source?.type !== 'live') {
		return (
			<WidgetEmpty
				icon={<SlidersHorizontalIcon aria-hidden />}
				title="Live connection required"
				description="Connect to a robot to tune its values."
			/>
		);
	}
	if (remoteId(source.host) !== undefined) {
		return (
			<WidgetEmpty
				icon={<SlidersHorizontalIcon aria-hidden />}
				title="Remote connections are read-only"
				description="Connect directly to the robot to tune its values."
			/>
		);
	}
	if (source.status === 'connecting') {
		return <WidgetLoading label="Connecting to robot…" />;
	}
	return <Tunables key={source.host} bindings={bindings} status={source.status} layout={layout} />;
}

/** Why values can't be applied while the robot code isn't connected */
const notConnectedLabels: Record<LiveStatus, string> = {
	connecting: 'Disconnected',
	connected: 'Connected',
	'no-robot-code': 'No robot code',
	reconnecting: 'Reconnecting',
	disconnected: 'Disconnected',
};

function Tunables({ bindings, layout, status }: Pick<WidgetProps, 'bindings' | 'layout'> & { status: LiveStatus }) {
	const entries = useEntries();
	const listed = tuningBindings(bindings, entries);
	const suggestions = useSuggestions(layout, entries, listed, status === 'connected');
	const connected = status === 'connected';
	const widget = use(WidgetBindingsContext);

	const version = useDataVersion();
	const { tunables, sections } = listSections(listed, version);
	const values = appliedValues(tunables, version);
	const { previous, changes } = useTuningHistory();

	const { staged, setStaged, drafts, setDrafts, restore } = useTuningEdits(tunables, values);
	const stagedValues = Object.fromEntries(Object.entries(staged).map(([name, { value }]) => [name, value]));
	// Staged values the robot's value changed under, ex. someone else applied another value
	const stale = new Set(
		tunables.flatMap((tunable) => {
			const { name } = tunable.entry;
			return name in staged && !sameTunableValue(staged[name]!.base, values[name]) ? [name] : [];
		}),
	);
	const [applying, setApplying] = useState(false);
	const stagedCount = Object.keys(staged).length;
	// Invalid values aren't staged, but Discard still clears them
	const hasInvalid = tunables.some((tunable) => {
		const draft = drafts[tunable.entry.name];
		return draft !== undefined && parseDraft(tunable, draft) === undefined;
	});

	const editing: Editing = {
		applied: values,
		restore: (target, value) => restore((tunable) => (tunable === target ? value : undefined)),
		staged: stagedValues,
		stale,
		drafts,
		previous,
		edit: (tunable, draft) => {
			const { name } = tunable.entry;
			const value = draft === undefined ? undefined : parseDraft(tunable, draft);
			setDrafts(draft === undefined ? without(drafts, name) : { ...drafts, [name]: draft });
			setStaged(value === undefined ? without(staged, name) : stage(staged, tunable, value));
		},
		commit: (tunable) => {
			const { name } = tunable.entry;
			const draft = drafts[name];
			if (draft !== undefined && parseDraft(tunable, draft) !== undefined) {
				const kept = committedDraft(tunable, draft);
				setDrafts(kept === undefined ? without(drafts, name) : { ...drafts, [name]: kept });
			}
		},
	};

	const discard = () => {
		setStaged({});
		setDrafts({});
	};
	// Fractions stay as they're typed after they're applied
	const applied = () => {
		setStaged({});
		setDrafts(
			Object.fromEntries(
				tunables.flatMap((tunable) => {
					const draft = drafts[tunable.entry.name];
					const kept =
						draft !== undefined && parseDraft(tunable, draft) !== undefined
							? committedDraft(tunable, draft)
							: undefined;
					return kept === undefined ? [] : [[tunable.entry.name, kept]];
				}),
			),
		);
	};
	const apply = () => {
		if (stagedCount === 0 || applying || !connected) {
			return;
		}
		setApplying(true);
		void applyTunables(tunables, stagedValues)
			.then(applied, showApplyError)
			.finally(() => setApplying(false));
	};

	// Anywhere in the widget, including its fields
	const panelRef = useRef<HTMLDivElement>(null);
	useHotkey(applyShortcut, apply, { target: panelRef, ignoreInputs: false });

	const actions = (
		<TuningActions
			suggestions={suggestions}
			tunables={tunables}
			bindings={bindings}
			last={changes.findLast(({ before }) => tunables.some(({ entry }) => entry.name in before))?.before}
			restore={restore}
		/>
	);
	if (tunables.length === 0) {
		return <EmptyTunables bindings={bindings} suggestions={suggestions} actions={actions} />;
	}

	return (
		// Focusable so clicking anywhere in the panel lets its shortcut work
		<div ref={panelRef} tabIndex={-1} {...stylex.props(styles.panel)}>
			<FadingScrollArea
				label="Tuning values"
				data-tuning-values=""
				xstyle={styles.values}
				contentStyle={styles.valueRows}
			>
				{sections.map((section) =>
					section.array ? (
						<ArrayTunable
							key={section.key}
							tunable={section.tunable}
							editing={editing}
							layout={section.binding.role}
							onLayoutChange={
								widget && !widget.locked && !section.binding.name.endsWith('/*')
									? (role) => widget.setRole(section.binding.id, role)
									: undefined
							}
						/>
					) : (
						<TuningSection key={section.key} table={section.key}>
							<ScalarHeader />
							{section.tunables.map((tunable) => (
								<ScalarRow key={tunable.entry.name} tunable={tunable} editing={editing} />
							))}
						</TuningSection>
					),
				)}
			</FadingScrollArea>
			<HStack gap={2} vAlign="center" xstyle={styles.footer}>
				{actions}
				<HStack gap={1.5} vAlign="center" xstyle={styles.status}>
					{status === 'reconnecting' && <Spinner size="sm" aria-label="Reconnecting" />}
					<Notes
						notes={[
							stagedCount > 0 && { text: `${stagedCount} staged`, morphKey: 'staged' },
							stale.size > 0 && { text: `${stale.size} changed`, morphKey: 'changed', warning: true },
							!connected && { text: notConnectedLabels[status] },
						]}
					/>
				</HStack>
				<Button
					label="Discard"
					variant="ghost"
					size="sm"
					isDisabled={stagedCount === 0 && !hasInvalid}
					onClick={discard}
				/>
				<Button
					label={stale.size > 0 ? 'Apply anyway' : 'Apply'}
					variant="primary"
					size="sm"
					isDisabled={stagedCount === 0 || !connected}
					isLoading={applying}
					endContent={<InlineShortcut hotkey={applyShortcut} />}
					onClick={apply}
				/>
			</HStack>
		</div>
	);
}

function EmptyTunables({
	bindings,
	suggestions,
	actions,
}: Pick<WidgetProps, 'bindings'> & { suggestions: ReturnType<typeof useSuggestions>; actions: ReactNode }) {
	const widget = use(WidgetBindingsContext);
	const dashboardId = use(DashboardIdContext);
	if (bindings.length === 0) {
		return (
			<NoEntries>
				<Recommendations suggestions={suggestions} />
			</NoEntries>
		);
	}
	return (
		<WidgetEmpty
			icon={<SlidersHorizontalIcon />}
			title="No data"
			description="The robot doesn't publish any of these tunables."
		>
			{widget && !widget.locked && (
				<HStack gap={1} vAlign="center">
					<Button label="Edit entries" size="sm" onClick={() => startEditing(dashboardId, widget.paneId)} />
					{bindings.some((binding) => binding.name.endsWith('/*')) && actions}
				</HStack>
			)}
		</WidgetEmpty>
	);
}
