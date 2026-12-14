import { useCollapsible } from '@astryxdesign/core/Collapsible';
import { Icon } from '@astryxdesign/core/Icon';
import { Divider } from '@astryxdesign/core/Divider';
import { IconButton } from '@astryxdesign/core/IconButton';
import {
	colorVars,
	durationVars,
	easeVars,
	radiusVars,
	spacingVars,
	typeScaleVars,
	typographyVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import PlusIcon from 'lucide-react/icons/plus';
import { useDraggable } from '@dnd-kit/react';
import { useSelector } from '@tanstack/react-store';
import { type ComponentProps, Suspense, use, useEffect } from 'react';
import {
	computedSectionOpen,
	type Editor,
	editComputed,
	loadEditor,
	newComputed,
	preloadEditor,
	useComputedEdit,
} from '@/computed/editing';
import { useComputedEntries } from '@/dashboards/computed';
import { addDashboardWidget } from '@/dashboards/add-widget';
import { DashboardIdContext } from '@/dashboards/panes';
import { AppActionMenu, AppContextMenu, type MenuEntry } from '@/components/app-context-menu';
import { getVisibleEntry, setDefinedFormulas } from '@/data/data-store';
import { computedMenuItems, entryMenuItems } from '@/entries/entry-menu';
import { FittedEntryName } from '@/entries/fitted-entry-name';
import { defaultWidget } from '@/widgets/registry';
import { computedRowMarker } from './markers.stylex';
import { type EntryDragData, entryDragType, entryRowSensors } from '@/entries/drag';
import { SectionBody } from '@/entries/section-body';
import { SectionHeaderLabel } from '@/entries/section-header-label';

function ComputedEditor(props: ComponentProps<Editor['ComputedEditor']>) {
	const editor = use(loadEditor());
	return <editor.ComputedEditor {...props} />;
}

const styles = stylex.create({
	section: {
		display: 'flex',
		flexDirection: 'column',
		flexShrink: 0,
		minHeight: 0,
		maxHeight: '50%',
	},
	header: {
		display: 'flex',
		flexShrink: 0,
		alignItems: 'center',
		marginInline: spacingVars['--spacing-2'],
	},
	toggle: {
		display: 'flex',
		flex: 1,
		minWidth: 0,
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		height: 28,
		paddingInline: '0.625rem',
		borderRadius: radiusVars['--radius-element'],
		outline: 'none',
		cursor: 'pointer',
		// Like other sidebar section headers, only keyboard focus fills it
		backgroundColor: {
			default: null,
			':focus-visible': colorVars['--color-overlay-hover'],
		},
	},
	chevron: {
		transitionProperty: 'transform',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	open: {
		transform: 'rotate(90deg)',
	},
	list: {
		overflowY: 'auto',
		minHeight: '5rem',
		paddingBottom: spacingVars['--spacing-2'],
	},
	empty: {
		paddingBlock: spacingVars['--spacing-1'],
		paddingInline: spacingVars['--spacing-4'],
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
		textWrap: 'balance',
	},
	row: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		marginInline: spacingVars['--spacing-2'],
		paddingInlineEnd: spacingVars['--spacing-1'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: {
			default: null,
			':hover': colorVars['--color-overlay-hover'],
			':has(:focus-visible)': colorVars['--color-overlay-hover'],
		},
	},
	edit: {
		display: 'flex',
		flexDirection: 'column',
		flex: 1,
		minWidth: 0,
		paddingBlock: spacingVars['--spacing-1'],
		paddingInlineStart: '0.625rem',
		textAlign: 'start',
		outline: 'none',
	},
	// Like the entry tree's rows, shown while the row is hovered or focused
	actions: {
		flexShrink: 0,
		opacity: {
			default: 0,
			'@media (hover: none)': 1,
			':is([aria-expanded=true])': 1,
			[stylex.when.ancestor(':hover', computedRowMarker)]: 1,
			[stylex.when.ancestor(':focus-within', computedRowMarker)]: 1,
		},
	},
	name: {
		minWidth: 0,
		fontSize: typeScaleVars['--text-label-size'],
		lineHeight: typeScaleVars['--text-label-leading'],
	},
	formula: {
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		color: colorVars['--color-text-secondary'],
		fontFamily: typographyVars['--font-family-code'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
	},
});

/** A computed entry, edited when clicked and dragged onto widgets like the entry tree's rows */
function ComputedRow({
	name,
	formula,
	unit,
	others,
}: {
	name: string;
	formula: string;
	unit: string | undefined;
	/** The other computed entries, the name is shortened as long as it's told apart from them */
	others: readonly string[];
}) {
	const { ref } = useDraggable<EntryDragData>({
		id: `computed:${name}`,
		type: entryDragType,
		sensors: entryRowSensors,
		data: { name },
	});
	const dashboardId = use(DashboardIdContext);
	// The entry's actions in the entry tree, or only editing it while no source has it
	const items = (): MenuEntry[] => {
		const entry = getVisibleEntry(name);
		if (!entry) {
			return computedMenuItems(dashboardId, name);
		}
		const widget = defaultWidget(entry);
		const actions = entryMenuItems(
			dashboardId,
			entry,
			undefined,
			widget && (() => addDashboardWidget(dashboardId, widget)),
		);
		return actions.at(-1) === 'separator' ? actions.slice(0, -1) : actions;
	};
	return (
		<AppContextMenu items={items} label="Entry actions">
			<div ref={ref} {...stylex.props(computedRowMarker, styles.row)}>
				<button type="button" {...stylex.props(styles.edit)} onClick={() => editComputed(name, formula, unit)}>
					<span {...stylex.props(styles.name)}>
						<FittedEntryName name={name} distinctFrom={others} />
					</span>
					<span {...stylex.props(styles.formula)}>{formula}</span>
				</button>
				<AppActionMenu
					items={items}
					label="Entry actions"
					accessibleLabel={`Actions for ${name}`}
					triggerXstyle={styles.actions}
				/>
			</div>
		</AppContextMenu>
	);
}

/**
 * The computed entries the dashboard defines. Collapsed by default, kept at the bottom of the entry
 * browser above the hidden entries.
 */
export function ComputedSection() {
	const dashboardId = use(DashboardIdContext);
	const computed = useComputedEntries(dashboardId);
	const {
		isOpen: open,
		triggerProps,
		regionProps,
	} = useCollapsible({
		isCollapsible: { isOpen: useSelector(computedSectionOpen), onOpenChange: computedSectionOpen.set },
	});

	return (
		<section aria-label="Computed entries" {...stylex.props(styles.section)}>
			<Divider />
			<div {...stylex.props(styles.header)} onPointerEnter={preloadEditor} onFocus={preloadEditor}>
				<button type="button" {...triggerProps} {...stylex.props(styles.toggle)}>
					<Icon icon={ChevronRightIcon} size="sm" color="secondary" xstyle={[styles.chevron, open && styles.open]} />
					<SectionHeaderLabel section="computed" count={computed.size} />
				</button>
				<IconButton
					label="New computed entry"
					icon={<PlusIcon />}
					variant="ghost"
					size="sm"
					onClick={() => {
						newComputed();
					}}
				/>
			</div>
			<SectionBody open={open} {...regionProps}>
				<div
					{...stylex.props(styles.list)}
					onPointerEnter={preloadEditor}
					onDoubleClick={(event) => {
						// Double-clicking the space around the entries adds one, like a file tree's blank space
						if (event.target instanceof Element && event.target.closest('button') === null) {
							newComputed();
						}
					}}
				>
					{computed.size === 0 && (
						<p {...stylex.props(styles.empty)}>
							This dashboard has no computed entries. Double-click here or press + to add one.
						</p>
					)}
					{[...computed].map(([name, { formula, unit }]) => (
						<ComputedRow
							key={name}
							name={name}
							formula={formula}
							unit={unit}
							others={[...computed.keys()].filter((other) => other !== name)}
						/>
					))}
				</div>
			</SectionBody>
		</section>
	);
}

/** Keep formulas active and the editor mounted even when the entry browser closes. */
export function DashboardComputedEntries({ dashboardId }: { dashboardId: string }) {
	// Every shown source calculates the computed entries this dashboard defines
	const computed = useComputedEntries(dashboardId);
	useEffect(() => {
		setDefinedFormulas(computed);
		return () => setDefinedFormulas(new Map());
	}, [computed]);

	const edit = useComputedEdit();
	return (
		edit && (
			<Suspense>
				<ComputedEditor key={edit.key} dashboardId={dashboardId} edit={edit} />
			</Suspense>
		)
	);
}
