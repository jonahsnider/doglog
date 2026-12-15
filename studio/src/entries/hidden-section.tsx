import { useCollapsible } from '@astryxdesign/core/Collapsible';
import { Icon } from '@astryxdesign/core/Icon';
import { useDroppable } from '@dnd-kit/react';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import { useState } from 'react';
import { Divider } from '@astryxdesign/core/Divider';
import { colorVars, durationVars, easeVars, radiusVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import type { EditedWidget } from '@/entries/edited-widget';
import type { EntrySectionDropData } from '@/entries/drag';
import { EntryRows } from '@/entries/entry-browser-rows';
import { SectionBody } from '@/entries/section-body';
import { SectionHeaderLabel } from '@/entries/section-header-label';
import { toggleSearchGroups, type EntryTreeView } from '@/entries/tree';

const styles = stylex.create({
	section: {
		display: 'flex',
		flexDirection: 'column',
		flexShrink: 0,
		minHeight: 0,
		maxHeight: '50%',
	},
	dropTarget: {
		backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 8%, transparent)`,
	},
	toggle: {
		display: 'flex',
		flexShrink: 0,
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		height: 28,
		marginInline: spacingVars['--spacing-1'],
		paddingInline: spacingVars['--spacing-1'],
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
		transitionDuration: durationVars['--duration-fast'],
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	open: {
		transform: 'rotate(90deg)',
	},
	rows: {
		minHeight: 0,
	},
});

/** Hidden entries and groups, collapsed by default and kept at the bottom of the entry browser */
export function HiddenSection({
	results,
	onExpandedChange,
	query,
	searchToggled,
	onSearchExpandedChange,
	dropTarget,
	edited,
}: {
	results: EntryTreeView;
	onExpandedChange: (next: string[]) => void;
	query: string;
	searchToggled: ReadonlySet<string>;
	onSearchExpandedChange: (expanded: string[], next: string[]) => void;
	dropTarget: boolean;
	edited: EditedWidget | undefined;
}) {
	const [expanded, setExpanded] = useState(false);
	const [collapsedQuery, setCollapsedQuery] = useState<string>();
	if (collapsedQuery !== undefined && collapsedQuery !== query) {
		setCollapsedQuery(undefined);
	}
	const searching = results.highlights !== undefined && results.items.length > 0;
	const {
		isOpen: open,
		triggerProps,
		regionProps,
	} = useCollapsible({
		isCollapsible: {
			isOpen: searching ? collapsedQuery !== query : expanded,
			onOpenChange: searching ? (next) => setCollapsedQuery(next ? undefined : query) : setExpanded,
		},
	});
	const view = toggleSearchGroups(results, searchToggled, 'hidden');
	const { ref } = useDroppable<EntrySectionDropData>({
		id: 'hidden',
		accept: (source) => source.data['section'] !== undefined,
		data: { section: 'hidden' },
	});

	return (
		<section ref={ref} aria-label="Hidden entries" {...stylex.props(styles.section, dropTarget && styles.dropTarget)}>
			<Divider />
			<button type="button" {...triggerProps} {...stylex.props(styles.toggle)}>
				<Icon icon={ChevronRightIcon} size="sm" color="secondary" xstyle={[styles.chevron, open && styles.open]} />
				<SectionHeaderLabel section="hidden" count={view.items.length} />
			</button>
			<SectionBody open={open} {...regionProps}>
				<EntryRows
					view={view}
					label="Hidden entries"
					xstyle={styles.rows}
					// The whole section shows where rows will be dropped
					dropSection={undefined}
					edited={edited}
					onExpandedChange={(next) => {
						if (view.highlights) {
							onSearchExpandedChange(view.expanded, next);
						} else {
							onExpandedChange(next);
						}
					}}
				/>
			</SectionBody>
		</section>
	);
}
