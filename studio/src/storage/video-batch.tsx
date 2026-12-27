import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { colorVars, spacingVars, radiusVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useVirtualizer } from '@tanstack/react-virtual';
import ChevronDownIcon from 'lucide-react/icons/chevron-down';
import { AnimatePresence } from 'motion/react';
import { useRef, useState } from 'react';
import { FadingScrollArea } from '@/components/fading-scroll-area';
import { EditVideos, VideoActions, type Edit } from '@/storage/edit-videos';
import { useMediaQuery } from '@/hooks/use-media-query';
import type { ChosenFile } from '@/storage/choose-files';
import { type RunOption, type VideoChoice, unsorted } from '@/storage/video-choices';

const styles = stylex.create({
	frame: {
		borderWidth: 1,
		borderStyle: 'solid',
		borderColor: colorVars['--color-border'],
		borderRadius: radiusVars['--radius-element'],
		overflow: 'hidden',
	},
	grid: {
		display: 'grid',
		alignItems: 'center',
		gridTemplateColumns: '24px minmax(0, 1fr) minmax(0, 0.8fr) minmax(0, 1.15fr)',
		gap: spacingVars['--spacing-3'],
		paddingInline: spacingVars['--spacing-3'],
	},
	compact: { gridTemplateColumns: '24px minmax(0,1fr)', gap: spacingVars['--spacing-1-5'] },
	header: { height: 38, backgroundColor: colorVars['--color-background-muted'] },
	viewport: { maxHeight: 'min(52dvh, 520px)' },
	rows: { position: 'relative' },
	row: {
		position: 'absolute',
		top: 0,
		insetInline: 0,
		borderTopWidth: 1,
		borderTopStyle: 'solid',
		borderTopColor: colorVars['--color-border'],
	},
	selected: { backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 8%, transparent)` },
	run: {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: spacingVars['--spacing-1'],
		width: '100%',
		minWidth: 0,
		cursor: 'pointer',
		color: colorVars['--color-text-primary'],
		padding: spacingVars['--spacing-2'],
		backgroundColor: { default: 'transparent', ':hover': colorVars['--color-overlay-hover'] },
		borderWidth: 0,
		borderRadius: radiusVars['--radius-element'],
	},
});

const recorded = new Intl.DateTimeFormat(undefined, {
	month: 'short',
	day: 'numeric',
	hour: 'numeric',
	minute: '2-digit',
});
function VideoFields({
	file,
	choice,
	compact,
	option,
	setCamera,
	chooseRun,
}: {
	file: ChosenFile;
	choice: VideoChoice;
	compact: boolean;
	option: RunOption | undefined;
	setCamera: (camera: string) => void;
	chooseRun: () => void;
}) {
	const label = option?.label ?? (choice.run === unsorted ? 'Unsorted' : 'Run unavailable');
	const info = (
		<VStack gap={0}>
			<div title={file.name}>
				<Text type="label" maxLines={1}>
					{file.name}
				</Text>
			</div>
			{choice.start !== undefined && (
				<Text type="supporting" color="secondary">
					{recorded.format(choice.start)}
				</Text>
			)}
		</VStack>
	);
	const cameraInput = (
		<TextInput
			label={`Camera name for ${file.name}`}
			isLabelHidden
			width="100%"
			placeholder="Stands"
			value={choice.camera}
			onChange={setCamera}
		/>
	);
	const run =
		choice.run === '' ? (
			<Text color="secondary">Checking…</Text>
		) : (
			<button
				type="button"
				{...stylex.props(styles.run)}
				title={label}
				aria-label={`Run for ${file.name}, ${label}`}
				onClick={chooseRun}
			>
				<Text maxLines={1} color={option ? 'primary' : 'secondary'}>
					{label}
				</Text>
				<Icon icon={ChevronDownIcon} size="sm" color="secondary" />
			</button>
		);
	return compact ? (
		<VStack gap={1}>
			{info}
			{cameraInput}
			{run}
		</VStack>
	) : (
		<>
			{info}
			{cameraInput}
			{run}
		</>
	);
}

export function VideoBatch({
	files,
	choices,
	options,
	byId,
	update,
}: {
	files: ChosenFile[];
	choices: VideoChoice[];
	options: RunOption[];
	byId: Map<string, RunOption>;
	update: (indexes: number[], patch: Partial<VideoChoice>) => void;
}) {
	const compact = useMediaQuery('(width < 760px)');
	const [onlyUnmatched, setOnlyUnmatched] = useState(false);
	const [selection, setSelection] = useState<number[]>([]);
	const [edit, setEdit] = useState<Edit>();
	const viewport = useRef<HTMLDivElement>(null);
	const indexes = files.map((_, i) => i);
	const unmatched = indexes.filter((i) => choices[i]!.run !== '' && !byId.has(choices[i]!.run));
	const shown = onlyUnmatched ? unmatched : indexes;
	const selected = new Set(selection);
	const checked = shown.filter((i) => selected.has(i));
	const checking = choices.filter((c) => c.run === '').length;
	const rowHeight = compact ? 126 : 62;
	// react-doctor-disable-next-line react-hooks-js/incompatible-library -- The virtualizer manages its own scroll state.
	const virtualizer = useVirtualizer({
		count: shown.length,
		getScrollElement: () => viewport.current,
		getItemKey: (i) => shown[i]!,
		estimateSize: () => rowHeight,
		overscan: 3,
		useFlushSync: false,
	});
	const changeFilter = (filter: string) => {
		setOnlyUnmatched(filter === 'unmatched');
		setSelection([]);
		virtualizer.scrollToOffset(0);
	};
	const close = () => setEdit(undefined);
	const waiting = checked.some((i) => choices[i]!.run === '');
	return (
		<VStack gap={3}>
			<HStack gap={2} wrap="wrap" vAlign="center" hAlign="between">
				<SegmentedControl
					label="Show videos"
					size="sm"
					value={onlyUnmatched ? 'unmatched' : 'all'}
					onChange={changeFilter}
				>
					<SegmentedControlItem label={`All (${files.length})`} value="all" />
					<SegmentedControlItem label={`Needs a run (${unmatched.length})`} value="unmatched" />
				</SegmentedControl>
				<VideoActions
					checked={checked}
					checking={checking}
					matched={files.length - unmatched.length}
					waiting={waiting}
					setEdit={setEdit}
				/>
			</HStack>
			{shown.length === 0 ? (
				<Text color="secondary">{checking ? 'Checking videos…' : 'All videos have a run.'}</Text>
			) : (
				<div {...stylex.props(styles.frame)}>
					<div {...stylex.props(styles.grid, compact && styles.compact, styles.header)}>
						<CheckboxInput
							size="sm"
							label="Select all shown videos"
							isLabelHidden
							value={checked.length === shown.length || (checked.length === 0 ? false : 'indeterminate')}
							onChange={(all) => setSelection(all ? shown : [])}
						/>
						<Text type="label">Video</Text>
						{!compact && (
							<>
								<Text type="label">Camera name</Text>
								<Text type="label">Run</Text>
							</>
						)}
					</div>
					<FadingScrollArea ref={viewport} label="Videos" overscroll="contain" xstyle={styles.viewport}>
						<div {...stylex.props(styles.rows)} style={{ height: virtualizer.getTotalSize() }}>
							{virtualizer.getVirtualItems().map(({ index, start }) => {
								const i = shown[index]!;
								const file = files[i]!;
								const choice = choices[i]!;
								const option = byId.get(choice.run);
								return (
									<div
										key={i}
										{...stylex.props(
											styles.grid,
											compact && styles.compact,
											styles.row,
											selected.has(i) && styles.selected,
										)}
										style={{ height: rowHeight, transform: `translateY(${start}px)` }}
									>
										<CheckboxInput
											size="sm"
											label={`Select ${file.name}`}
											isLabelHidden
											value={selected.has(i)}
											onChange={(on) => setSelection(on ? [...checked, i] : checked.filter((item) => item !== i))}
										/>
										<VideoFields
											file={file}
											choice={choice}
											compact={compact}
											option={option}
											setCamera={(camera) => update([i], { camera })}
											chooseRun={() => setEdit({ field: 'run', indexes: [i], value: choice.run })}
										/>
									</div>
								);
							})}
						</div>
					</FadingScrollArea>
				</div>
			)}
			<AnimatePresence>
				{edit && (
					<EditVideos
						edit={edit}
						options={options}
						close={close}
						apply={(value) => {
							update(edit.indexes, { [edit.field]: value });
							setSelection([]);
							close();
						}}
					/>
				)}
			</AnimatePresence>
		</VStack>
	);
}
