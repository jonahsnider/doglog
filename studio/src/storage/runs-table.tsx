// oxlint-disable max-lines -- The table's columns, search, and actions share its helpers
import { iconStyles } from '../components/icon.stylex';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Spinner } from '@astryxdesign/core/Spinner';
import {
	PowerSearch,
	type PowerSearchField,
	type PowerSearchFilter,
	type PowerSearchHandle,
	usePowerSearchConfig,
} from '@astryxdesign/core/PowerSearch';
import {
	Table,
	type BodyCellRenderProps,
	type HeaderCellRenderProps,
	type TableColumn,
	type TablePlugin,
	TableCell,
	pixel,
	proportional,
	useTableSelection,
	useTableSelectionState,
} from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { colorVars, durationVars, easeVars, radiusVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import { mergeRefs } from '@astryxdesign/core/utils';
import * as stylex from '@stylexjs/stylex';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import CircleCheckIcon from 'lucide-react/icons/circle-check';
import ClockIcon from 'lucide-react/icons/clock';
import CloudIcon from 'lucide-react/icons/cloud';
import CloudUploadIcon from 'lucide-react/icons/cloud-upload';
import SearchIcon from 'lucide-react/icons/search';
import TriangleAlertIcon from 'lucide-react/icons/triangle-alert';
import type { LucideIcon } from 'lucide-react/types';
import { useHotkey } from '@tanstack/react-hotkeys';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
	type HTMLAttributes,
	type MouseEvent,
	type ReactNode,
	type RefObject,
	type SyntheticEvent,
	useEffect,
	useRef,
	useState,
} from 'react';
import { shortcuts } from '@/commands/commands';
import { AppActionMenu, AppContextMenu, type MenuEntry } from '@/components/app-context-menu';
import { Shortcut } from '@/components/shortcut';
import { TextMorph } from '@/components/text-morph';
import { groupBy } from '@/lib/group-by';
import { useMobileLayout } from '@/lib/mobile-layout';
import { youtubeId } from '@/storage/format';
import { formatSize, runMatchLabel } from '@/sync/format';
import { runMenu } from '@/storage/log-links';
import { useStorageUrl } from '@/storage/media';
import { useCanReachStorage } from '@/storage/listing';
import { detailsLog, fillDetails } from '@/storage/run-details';
import { onDayChange, runSectionFor } from '@/storage/run-section';
import { savableLogs, saveRuns } from '@/storage/save-runs';
import { isOnThisComputer, isUploaded, missingFiles, openableLogs, thisDevice } from '@/storage/runs';
import type { UploadStatus } from '@/storage/uploads';
import { matchIcons } from '@/sync/match-icons';
import type { Run, RunLog, RunVideo } from '@/sync/runs';
import { formatRoughDuration, formatTime } from '@/timeline/format-time';

const styles = stylex.create({
	thumbnail: {
		display: 'block',
		width: 192,
		aspectRatio: '16 / 9',
		objectFit: 'cover',
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-muted'],
	},
	title: {
		display: 'flex',
		whiteSpace: 'normal',
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		minWidth: 0,
	},
	statusCell: {
		overflow: 'hidden',
		transitionProperty: 'width, min-width, padding-inline, opacity, visibility',
		transitionDuration: `calc(${durationVars['--duration-medium-min']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-move'],
	},
	hiddenStatus: { paddingInline: 0, opacity: 0, visibility: 'hidden' },
	duration: { whiteSpace: 'normal' },
	status: { display: 'flex', alignItems: 'center', gap: spacingVars['--spacing-1'] },
	locationIcon: { marginInline: 'auto' },
	// Section rows are quiet dividers, not data, so they don't take the hover fill
	sectionRow: { backgroundColor: 'transparent' },
	spacer: { padding: 0, borderWidth: 0 },
	sectionToggle: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-1'],
		padding: 0,
		borderWidth: 0,
		backgroundColor: 'transparent',
		color: colorVars['--color-text-secondary'],
		cursor: 'pointer',
	},
	chevron: { transitionProperty: 'transform', transitionDuration: '150ms' },
	expanded: { transform: 'rotate(90deg)' },
});

const dayFormat = new Intl.DateTimeFormat(undefined, {
	weekday: 'long',
	month: 'long',
	day: 'numeric',
	year: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const minuteFormat = new Intl.NumberFormat('en', { style: 'unit', unit: 'minute', unitDisplay: 'long' });
const hourFormat = new Intl.NumberFormat('en', { style: 'unit', unit: 'hour', unitDisplay: 'long' });
const dayDurationFormat = new Intl.NumberFormat('en', { style: 'unit', unit: 'day', unitDisplay: 'long' });

// Suggest exact filters alongside free text, e.g. "prac" offers "Kind is Practice match".
function suggestRunFilters(field: PowerSearchField): PowerSearchField {
	if (field.key !== 'event' && field.key !== 'kind') {
		return field;
	}
	return {
		...field,
		operators: field.operators.map((operator) =>
			operator.key === field.defaultOperator ? { ...operator, isValueOnlyMatchAllowed: true } : operator,
		),
	};
}

const kinds = [
	{ value: 'qualification', label: 'Qualification' },
	{ value: 'elimination', label: 'Elimination' },
	{ value: 'practice', label: 'Practice match' },
	{ value: 'other', label: 'Other' },
];

function formatDuration(seconds: number, mobile: boolean): string {
	if (mobile) {
		return formatRoughDuration(seconds * 1_000_000);
	}
	if (seconds < 30) {
		return 'less than 30 seconds';
	}
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) {
		return `~${minuteFormat.format(minutes)}`;
	}
	const hours = Math.round(seconds / 3600);
	return hours < 24 ? `~${hourFormat.format(hours)}` : `~${dayDurationFormat.format(Math.round(seconds / 86_400))}`;
}

/**
 * Whether a run is uploading, isn't uploaded yet, or has files missing from storage, and in the desktop app, whether
 * opening an uploaded run downloads it or opens it from this computer
 */
function runBadge(
	run: Run,
	hasStorage: boolean,
	upload: UploadStatus,
): { icon: LucideIcon; label: string; iconOnly?: boolean } | undefined {
	const missing = missingFiles(run).length;
	if (missing > 0) {
		const all = missing === run.logs.length + run.videos.length;
		return { icon: TriangleAlertIcon, label: all ? 'Missing' : `${missing} missing` };
	}
	if (!hasStorage || run.logs.length === 0) {
		return undefined;
	}
	if (upload.type === 'uploading' && run.logs.some((log) => log.name === upload.name)) {
		const progress = upload.size === 0 ? 1 : upload.uploaded / upload.size;
		return { icon: CloudUploadIcon, label: `${Math.floor(progress * 100)}%` };
	}
	if (!isUploaded(run)) {
		return { icon: ClockIcon, label: 'Not uploaded' };
	}
	// The web app opens every run from Cloud
	if (!STUDIO_NATIVE) {
		return undefined;
	}
	return isOnThisComputer(run)
		? { icon: CircleCheckIcon, label: `On ${thisDevice}`, iconOnly: true }
		: { icon: CloudIcon, label: 'In Cloud', iconOnly: true };
}

function statusColumn({
	shown,
	mobile,
	hasStorage,
	upload,
	opening,
	robot,
}: {
	shown: readonly RunItem[];
	mobile: boolean;
	hasStorage: boolean;
	upload: UploadStatus;
	opening: Run | undefined;
	robot: RobotActions | undefined;
}): TableColumn<RunItem> {
	const openingKey = opening && runId(opening);
	const visible =
		robot !== undefined ||
		shown.some(({ key, run }) => key === openingKey || runBadge(run, hasStorage, upload) !== undefined);
	const width = mobile ? 52 : 112;
	return {
		key: 'status',
		header: robot ? 'Storage' : mobile ? <VisuallyHidden>Status</VisuallyHidden> : 'Status',
		width: pixel(robot ? (mobile ? 96 : 128) : visible ? width : 0),
		align: mobile && !robot ? 'center' : 'start',
		renderCell: ({ key, run }) => {
			if (key === openingKey) {
				if (mobile) {
					return <Spinner size="sm" shade="subtle" aria-label="Opening…" />;
				}
				return (
					<Text type="supporting" color="secondary">
						<span {...stylex.props(styles.status)}>
							<Spinner size="sm" shade="subtle" aria-hidden />
							Opening…
						</span>
					</Text>
				);
			}
			if (robot) {
				return robot.storage(run);
			}
			const badge = runBadge(run, hasStorage, upload);
			if (!badge) {
				return null;
			}
			if (mobile && badge.icon === CloudUploadIcon) {
				return (
					<Text type="supporting" color="secondary" hasTabularNumbers>
						{badge.label}
					</Text>
				);
			}
			if (mobile || badge.iconOnly === true) {
				return (
					<Tooltip content={badge.label}>
						<Icon icon={badge.icon} size="sm" color="secondary" label={badge.label} xstyle={styles.locationIcon} />
					</Tooltip>
				);
			}
			return (
				<Text type="supporting" color="secondary" hasTabularNumbers>
					<span {...stylex.props(styles.status)}>
						<Icon icon={badge.icon} size="xsm" xstyle={iconStyles.inline} />
						<TextMorph as="span">{badge.label}</TextMorph>
					</span>
				</Text>
			);
		},
	};
}

// Keep the cells mounted so the browser can transition the column in both directions.
function animateStatusCell<T extends HeaderCellRenderProps | BodyCellRenderProps>(
	props: T,
	column: TableColumn<RunItem>,
) {
	if (column.key !== 'status') {
		return props;
	}
	return { ...props, xstyle: props.xstyle.concat(styles.statusCell, column.width?.value === 0 && styles.hiddenStatus) };
}

const statusMotion: TablePlugin<RunItem> = {
	rowModel: 'flat',
	transformHeaderCell: animateStatusCell,
	transformBodyCell: animateStatusCell,
};

/** Identifies a run in the table, runs only on this computer don't have an ID in Cloud */
const runId = (run: Run) => run.id ?? `local:${run.folder}`;

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** How many logs and videos the run has, ex. `2 logs, 1 video` */
function fileCounts(run: Run): string {
	return [count(run.logs.length, 'log'), count(run.videos.length, 'video')]
		.filter((text) => !text.startsWith('0 '))
		.join(', ');
}

/** A frame from the run's first video, beside its name so it doesn't cover neighboring names */
function RunPreview({ video, anchor }: { video: RunVideo; anchor: RefObject<HTMLElement | null> }) {
	const stored = useStorageUrl(video.poster, 'image');
	const youtube = video.youtube === undefined ? undefined : youtubeId(video.youtube);
	const src = stored ?? (youtube === undefined ? undefined : `https://i.ytimg.com/vi/${youtube}/mqdefault.jpg`);
	return src === undefined ? null : (
		<Tooltip
			anchorRef={anchor}
			placement="end"
			content={<img src={src} alt="" {...stylex.props(styles.thumbnail)} />}
		/>
	);
}

/**
 * A row of the table: a run and the key it's selected by, a section divider, or a spacer standing in for the rows scrolled
 * out of view. Dividers and spacers carry a run so the columns stay typed by run.
 */
type RunItem = {
	key: string;
	run: Run;
	sectionName?: string;
	section?: { name: string; label: string; count: number; collapsed: boolean };
	/** The spacer's height */
	spacer?: number;
};

/** Rows are about this tall in the compact table, the virtualizer measures the rows it renders */
const rowHeight = 38;

const isRunRow = (item: RunItem) => item.section === undefined && item.spacer === undefined;

/** The run's match icon and name, which opens it, with a frame from its first video in a tooltip */
function RunName({
	run,
	onOpen,
	robot,
}: {
	robot: RobotActions | undefined;
	run: Run;
	onOpen: (run: Run, logs?: readonly RunLog[]) => void;
}) {
	const matchIcon = run.kind === 'other' ? undefined : matchIcons[run.kind];
	const link = useRef<HTMLAnchorElement | HTMLButtonElement>(null);
	const [video] = run.videos;
	return (
		<span {...stylex.props(styles.title)}>
			{matchIcon && <Icon icon={matchIcon.icon} label={matchIcon.label} size="sm" />}
			{/* Option-click or Alt-click opens its vendor logs too */}
			<Link
				ref={link}
				isDisabled={robot?.paused}
				onClick={(event) => onOpen(run, event.altKey ? (robot ? run.logs : openableLogs(run)) : undefined)}
				type="inherit"
			>
				{robot?.name(run) ?? runName(run)}
			</Link>
			{video && <RunPreview video={video} anchor={link} />}
		</span>
	);
}

/** A video that isn't linked to a log only knows its day, from its `Unsorted` folder */
const runTime = (run: Run) => (run.logs.length === 0 || run.start === 0 ? undefined : timeFormat.format(run.start));
const runName = (run: Run) => runMatchLabel(run) ?? runTime(run) ?? run.videos[0]?.camera ?? '';

/** Actions for the selected runs in the table's header: saving, filling in details, and removing missing files */
function BulkMenu({
	runs,
	onRemoveMissing,
	onDone,
}: {
	runs: Run[];
	onRemoveMissing: ((runs: Run[]) => void) | undefined;
	onDone: () => void;
}) {
	const reachable = useCanReachStorage();
	const missing = runs.filter((run) => missingFiles(run).length > 0);
	const withoutDetails = reachable ? runs.filter((run) => detailsLog(run) !== undefined) : [];
	const savable = reachable ? runs.filter((run) => savableLogs(run).length > 0) : [];
	const act = (action: () => void) => () => {
		action();
		onDone();
	};
	const items: DropdownMenuOption[] = [];
	if (savable.length > 0) {
		items.push({
			label: STUDIO_NATIVE ? `Save to ${thisDevice}` : 'Download logs',
			onClick: act(() => void saveRuns(savable)),
		});
	}
	if (withoutDetails.length > 0) {
		items.push({ label: 'Fill in details', onClick: act(() => void fillDetails(withoutDetails)) });
	}
	if (onRemoveMissing && missing.length > 0) {
		items.push({
			label: 'Remove missing files from Cloud…',
			variant: 'destructive',
			onClick: act(() => onRemoveMissing(missing)),
		});
	}
	return <RunBulkActions items={items} />;
}
function RunBulkActions({ items }: { items: DropdownMenuOption[] }) {
	return (
		<MoreMenu
			label="Actions for the selected runs"
			size="sm"
			alignment="end"
			isDisabled={items.length === 0}
			items={items}
		/>
	);
}

/**
 * The rows near the page's scroll position, with spacers standing in for the rest, since teams can have thousands of
 * runs. `windowing` draws the spacers and measures the rows, it goes after plugins that replace a row's cells.
 */
function useWindowedRows(rows: RunItem[], columnCount: number) {
	const tableBox = useRef<HTMLDivElement>(null);
	const body = tableBox.current?.querySelector('tbody');
	const scroller = body?.closest('[data-page-scroll]');
	// Where the rows start in the page, below the search and the table's header
	const scrollMargin =
		body && scroller ? body.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop : 0;
	// react-doctor-disable-next-line react-hooks-js/incompatible-library -- React Compiler skips this hook rather than memoizing the mutable virtualizer
	const virtualizer = useVirtualizer({
		count: rows.length,
		getScrollElement: () => tableBox.current?.closest('[data-page-scroll]') ?? null,
		getItemKey: (index) => rows[index]!.key,
		estimateSize: () => rowHeight,
		overscan: 10,
		scrollMargin,
		// The page isn't measured on the first frame, so it shows a screen of rows instead of none
		initialRect: { width: 0, height: window.innerHeight },
		useFlushSync: false,
	});
	// Rows are laid out in the table's flow, between spacers, so a row that's taller than estimated already moves the rows
	// below it. Moving the scroll position too, as the virtualizer does for absolutely positioned rows, jumped the page
	// while scrolling.
	virtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false;
	const virtualRows = virtualizer.getVirtualItems();
	const before = (virtualRows[0]?.start ?? scrollMargin) - scrollMargin;
	const after = virtualizer.getTotalSize() - ((virtualRows.at(-1)?.end ?? scrollMargin) - scrollMargin);
	const spacerRow = (key: string, height: number): RunItem[] =>
		height > 0 && rows.length > 0 ? [{ key, run: rows[0]!.run, spacer: height }] : [];
	const windowed = [
		...spacerRow('spacer:before', before),
		...virtualRows.map(({ index }) => rows[index]!),
		...spacerRow('spacer:after', after),
	];
	// The index in `rows` of the first row given to the table
	const firstIndex = (virtualRows[0]?.index ?? 0) - (before > 0 ? 1 : 0);

	const windowing: TablePlugin<RunItem> = {
		rowModel: 'flat',
		transformBodyRow(props, { spacer }, index) {
			if (spacer === undefined) {
				// Measured in case rows are taller than the estimate, ex. with larger text
				return {
					...props,
					ref: mergeRefs(props.ref, virtualizer.measureElement),
					htmlProps: { ...props.htmlProps, ['data-index' as string]: firstIndex + index },
				};
			}
			return {
				...props,
				htmlProps: { ...props.htmlProps, 'aria-hidden': true },
				xstyle: props.xstyle.concat(styles.sectionRow),
				children: <TableCell colSpan={columnCount} xstyle={styles.spacer} style={{ height: spacer }} />,
			};
		},
	};
	return { tableBox, windowed, windowing };
}

interface RobotActions {
	paused: boolean;
	name: (run: Run) => string | undefined;
	storage: (run: Run) => string;
	menu: (run: Run) => MenuEntry[];
	bulk: (runs: Run[], clear: () => void) => DropdownMenuOption[];
}

/** Checkbox and shortcut selection over the search results, with ranges following expanded sections in table order. */
function useRunSelection(shown: RunItem[], rows: RunItem[], robot?: RobotActions) {
	const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
	const anchor = useRef<string>(undefined);
	const ctrlClickHandled = useRef(false);
	const { selectionConfig, selectionState } = useTableSelectionState({
		data: shown,
		idKey: 'key',
		selectedKeys,
		setSelectedKeys,
	});
	const clearSelection = () => {
		anchor.current = undefined;
		selectionState.clearSelection();
	};
	const selectAll: typeof selectionConfig.onSelectAll = (event) => {
		anchor.current = undefined;
		selectionConfig.onSelectAll(event);
	};
	useHotkey('Mod+A', () => selectAll({ isAllSelected: true }), { enabled: shown.length > 0, ignoreInputs: true });

	const selectItem: typeof selectionConfig.onSelectItem = (event) => {
		anchor.current = event.item.key;
		selectionConfig.onSelectItem(event);
	};
	const selection = useTableSelection({
		...selectionConfig,
		onSelectAll: selectAll,
		onSelectItem: selectItem,
		getIsItemSelectable: isRunRow,
		getRowLabel: ({ run }) => robot?.name(run) ?? runName(run),
	});
	const selectRun = (event: MouseEvent<HTMLTableRowElement>, item: RunItem) => {
		// On macOS a Ctrl-left-click can fire contextmenu instead of click. Leave actual right-clicks alone.
		if (
			event.button !== 0 ||
			(event.type === 'contextmenu' && !event.ctrlKey) ||
			!(event.shiftKey || event.metaKey || event.ctrlKey) ||
			!(event.target instanceof Element) ||
			!event.currentTarget.contains(event.target) ||
			event.target.closest('[aria-haspopup="menu"]')
		) {
			return;
		}
		// Handle the gesture before the run name opens or a checkbox toggles the same row.
		event.preventDefault();
		event.stopPropagation();
		if (event.type === 'contextmenu') {
			ctrlClickHandled.current = true;
		} else if (event.ctrlKey && ctrlClickHandled.current) {
			// WebKit sends a click too; the contextmenu already handled this press.
			return;
		}
		if (!event.shiftKey) {
			selectItem({ item, isSelected: !selectedKeys.has(item.key) });
			return;
		}
		const from = rows.findIndex((row) => row.key === anchor.current);
		if (from === -1) {
			anchor.current = item.key;
			setSelectedKeys(new Set([item.key]));
			return;
		}
		const to = rows.findIndex((row) => row.key === item.key);
		setSelectedKeys(
			new Set(
				rows
					.slice(Math.min(from, to), Math.max(from, to) + 1)
					.filter((row) => isRunRow(row))
					.map((row) => row.key),
			),
		);
	};
	const runActions: TablePlugin<RunItem> = {
		rowModel: 'flat',
		transformBodyRow(props, item) {
			if (!isRunRow(item)) {
				return props;
			}
			const htmlProps: HTMLAttributes<HTMLTableRowElement> = {
				...props.htmlProps,
				['data-run' as string]: item.key,
				onPointerDownCapture: () => {
					ctrlClickHandled.current = false;
				},
				onClickCapture: (event) => selectRun(event, item),
				onContextMenuCapture: (event) => selectRun(event, item),
			};
			return { ...props, htmlProps };
		},
	};
	const selectedRuns = shown.filter(({ key }) => selectedKeys.has(key)).map(({ run }) => run);
	return { selection, runActions, selectedRuns, clearSelection };
}

function groupBySection(shown: RunItem[], collapsed: ReadonlySet<string>) {
	const rows: RunItem[] = [];
	for (const [name, items] of groupBy(shown, (item) => item.sectionName!)) {
		const events = [...new Set(items.flatMap(({ run }) => (run.event === undefined ? [] : [run.event])))];
		const label = events.length > 0 ? `${name}\u2003${events.join(', ')}` : name;
		const isCollapsed = collapsed.has(name);
		rows.push({
			key: `section:${name}`,
			run: items[0]!.run,
			section: { name, label, count: items.length, collapsed: isCollapsed },
		});
		if (!isCollapsed) {
			rows.push(...items);
		}
	}

	return rows;
}

/** Runs newest first, grouped by recency, with a search over them next to `tools` */
export function RunsTable({
	runs,
	hasStorage,
	upload,
	opening,
	tools,
	onOpen,
	onRemoveMissing,
	onSearch,
	robot,
}: {
	runs: readonly Run[];
	hasStorage: boolean;
	upload: UploadStatus;
	/** The run being opened, which shows it's loading */
	opening?: Run;
	tools?: ReactNode;
	robot?: RobotActions;
	/** Open a run's logs, its robot logs unless `logs` names others */
	onOpen: (run: Run, logs?: readonly RunLog[]) => void;
	/** Remove runs' missing files from Cloud, after confirming */
	onRemoveMissing?: (runs: Run[]) => void;
	/** Find runs that match text searched for, which aren't here yet */
	onSearch?: ((text: string) => void) | undefined;
}) {
	const events = [...new Set(runs.flatMap((run) => (run.event === undefined ? [] : [run.event])))].toSorted();
	const { config, applyFilters } = usePowerSearchConfig([
		{ key: 'text', type: 'string', label: 'Match, event, date, or file' },
		{ key: 'event', type: 'enum', label: 'Event', enumValues: events.map((event) => ({ value: event, label: event })) },
		{ key: 'kind', type: 'enum', label: 'Kind', enumValues: kinds },
		...(robot
			? []
			: ([
					{ key: 'video', type: 'boolean', label: 'Has video' },
					{ key: 'missing', type: 'boolean', label: 'Has missing files' },
					{ key: 'details', type: 'boolean', label: 'Missing details' },
				] as const)),
		{ key: 'files', type: 'string_list', label: 'File name' },
	] as const);
	const [filters, setFilters] = useState<readonly PowerSearchFilter[]>([]);
	const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
	const search = useRef<PowerSearchHandle>(null);
	useHotkey(shortcuts.searchRuns, () => search.current?.focusTypeahead());
	const mobile = useMobileLayout();
	// Typing without picking a field searches everything a run is known by
	const searchConfig = {
		...config,
		contentSearchFieldKey: 'text',
		fields: config.fields.map(suggestRunFilters),
	};

	const [sectionFor, setSectionFor] = useState(() => runSectionFor());
	useEffect(() => onDayChange(() => setSectionFor(() => runSectionFor())), []);
	const fields = runs.map((run) => {
		const files = [...run.logs.map((log) => log.name), ...run.videos.flatMap((video) => video.file ?? [])];
		const sectionName = sectionFor(run.start);
		const date =
			run.start === 0 ? [] : [dayFormat.format(run.start), shortDate.format(run.start), timeFormat.format(run.start)];
		return {
			sectionName,
			text: [sectionName, run.match, runMatchLabel(run), run.event, robot?.storage(run), ...date, ...files]
				.filter((part) => part !== undefined)
				.join(' '),
			event: run.event ?? '',
			kind: run.kind,
			video: run.videos.length > 0,
			missing: missingFiles(run).length > 0,
			details: detailsLog(run) !== undefined,
			files,
			run,
		};
	});
	const shown = applyFilters(filters, fields).map(({ run, sectionName }): RunItem => ({
		key: runId(run),
		run,
		sectionName,
	}));
	const toggleSection = (name: string) => {
		setCollapsed((current) => {
			const next = new Set(current);
			if (!next.delete(name)) {
				next.add(name);
			}
			return next;
		});
	};
	const rows = groupBySection(shown, collapsed);
	const { selection, runActions, selectedRuns, clearSelection } = useRunSelection(shown, rows, robot);
	const menuFor = (run: Run) => (robot ? robot.menu(run) : runMenu(run, { onOpen, onRemoveMissing }));

	const columns: TableColumn<RunItem>[] = [
		{
			key: 'name',
			header: selectedRuns.length > 0 ? `${count(selectedRuns.length, 'run')} selected` : 'Run',
			width: mobile ? proportional(1, { minWidth: 70 }) : proportional(2),
			renderCell: ({ run, sectionName }) => (
				<VStack>
					<RunName robot={robot} run={run} onOpen={onOpen} />
					{run.start !== 0 && sectionName !== 'Today' && sectionName !== 'Yesterday' && (
						<Text type="supporting" color="secondary">
							{shortDate.format(run.start)}
						</Text>
					)}
				</VStack>
			),
		},
		...(mobile
			? []
			: [
					{
						key: 'time',
						header: 'Time',
						width: pixel(96),
						// Runs without a match are named after their time already
						renderCell: ({ run }: RunItem) =>
							run.match === undefined && robot?.name(run) === undefined ? undefined : runTime(run),
					},
				]),
		{
			key: 'duration',
			header: robot ? 'Size' : 'Duration',
			width: pixel(mobile ? 76 : 156),
			align: 'end',
			renderCell: ({ run }) =>
				robot ? (
					formatSize(run.logs.reduce((sum, log) => sum + log.size, 0))
				) : run.duration === undefined ? undefined : (
					<div {...stylex.props(styles.duration)}>
						<Tooltip content={formatTime(run.duration * 1_000_000, 0, 'clock')}>
							{formatDuration(run.duration, mobile)}
						</Tooltip>
					</div>
				),
		},
		...(mobile
			? []
			: [{ key: 'files', header: 'Files', width: proportional(2), renderCell: ({ run }: RunItem) => fileCounts(run) }]),
		statusColumn({ shown, mobile, hasStorage, upload, opening, robot }),
		{
			key: 'actions',
			header: robot ? (
				<RunBulkActions items={robot.bulk(selectedRuns, clearSelection)} />
			) : (
				<BulkMenu runs={selectedRuns} onRemoveMissing={onRemoveMissing} onDone={clearSelection} />
			),
			width: pixel(48),
			align: 'end',
			renderCell: ({ run }) => {
				const menu = menuFor(run);
				return (
					menu.length > 0 && (
						<AppActionMenu
							label="Options"
							accessibleLabel={`Options for ${robot?.name(run) ?? runName(run)}`}
							items={() => menu}
						/>
					)
				);
			},
		},
	];

	const { tableBox, windowed, windowing } = useWindowedRows(rows, columns.length + 1);

	/** Section dividers span the table, following Astryx's custom row example. The selection column counts too. */
	const sections: TablePlugin<RunItem> = {
		rowModel: 'flat',
		transformBodyRow(props, { section }) {
			if (!section) {
				return props;
			}
			return {
				...props,
				xstyle: props.xstyle.concat(styles.sectionRow),
				children: (
					<TableCell colSpan={columns.length + 1}>
						<button
							type="button"
							aria-expanded={!section.collapsed}
							onClick={() => toggleSection(section.name)}
							{...stylex.props(styles.sectionToggle)}
						>
							<Icon
								icon={ChevronRightIcon}
								size="sm"
								xstyle={[iconStyles.inline, styles.chevron, !section.collapsed && styles.expanded]}
							/>
							<Text as="h2" type="supporting" color="secondary" hasTabularNumbers>
								{section.label} ({section.count})
							</Text>
						</button>
					</TableCell>
				),
			};
		},
	};

	const runActionsAt = (target: Element) => {
		const id = target.closest<HTMLElement>('[data-run]')?.dataset['run'];
		const run = id === undefined ? undefined : runs.find((other) => runId(other) === id);
		return run ? menuFor(run) : [];
	};
	const skipEmptyMenu = (event: SyntheticEvent) => {
		// ContextMenu opens even without entries. Keep the native behavior outside actionable run rows.
		if (!(event.target instanceof Element) || runActionsAt(event.target).length === 0) {
			event.stopPropagation();
		}
	};

	return (
		<VStack gap={4}>
			<HStack gap={2} vAlign="center" wrap="wrap">
				{tools}
				<StackItem size="fill">
					<PowerSearch
						config={searchConfig}
						filters={filters}
						onChange={(changed) => {
							setFilters(changed);
							for (const { field, value } of changed) {
								const texts = value.type === 'string' || value.type === 'string_list' ? [value.value].flat() : [];
								for (const text of field === 'text' || field === 'files' ? texts : []) {
									onSearch?.(text);
								}
							}
							// Actions only apply to runs the search shows
							clearSelection();
						}}
						label="Search runs"
						placeholder="Search by match, event, date, or file"
						startIcon={SearchIcon}
						resultCount={filters.length > 0 ? shown.length : undefined}
						handleRef={search}
						endContent={!mobile && filters.length === 0 ? <Shortcut hotkey={shortcuts.searchRuns} /> : undefined}
					/>
				</StackItem>
			</HStack>
			<AppContextMenu label="Run actions" items={runActionsAt}>
				<div ref={tableBox} onContextMenu={skipEmptyMenu} onTouchStart={skipEmptyMenu}>
					<Table
						data={windowed}
						idKey="key"
						columns={columns}
						plugins={{ selection, sections, windowing, runActions, statusMotion }}
						density="compact"
						textOverflow="truncate"
						hasHover
						emptyState={<Text color="secondary">{runs.length === 0 ? 'No runs yet' : 'No runs match the search'}</Text>}
					/>
				</div>
			</AppContextMenu>
		</VStack>
	);
}
