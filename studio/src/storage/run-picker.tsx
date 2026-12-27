import { Icon } from '@astryxdesign/core/Icon';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { colorVars, radiusVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useVirtualizer, defaultRangeExtractor } from '@tanstack/react-virtual';
import CheckIcon from 'lucide-react/icons/check';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useResizeObserver } from 'usehooks-ts';
import { type RunOption, unsorted } from '@/storage/video-choices';
import { formatRoughDuration } from '@/timeline/format-time';

const dayHeight = 32;
const runHeight = 40;

const styles = stylex.create({
	viewport: {
		'--scroll-fade-sticky': `${dayHeight}px`,
		overflowY: 'auto',
		overscrollBehavior: 'contain',
		height: 'min(40dvh, 320px)',
	},
	list: { position: 'relative' },
	row: { position: 'absolute', top: 0, insetInline: 0 },
	time: { flexShrink: 0, minWidth: '12ch', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
	sticky: { position: 'sticky', top: 0, zIndex: 1, backgroundColor: colorVars['--color-background-surface'] },
	day: { display: 'flex', alignItems: 'center', height: dayHeight, paddingInline: spacingVars['--spacing-2'] },
	option: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-2'],
		height: runHeight,
		paddingInline: spacingVars['--spacing-2'],
		borderRadius: radiusVars['--radius-element'],
		cursor: 'pointer',
		width: '100%',
		borderWidth: 0,
		textAlign: 'start',
		backgroundColor: { default: 'transparent', ':hover': colorVars['--color-overlay-hover'] },
	},
	active: { backgroundColor: colorVars['--color-overlay-hover'] },
	selected: {
		backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 10%, transparent)`,
		color: colorVars['--color-accent'],
	},
});

type RunPickerProps = {
	options: RunOption[];
	value: string;
	onChange: (value: string) => void;
	allowUnsorted?: boolean;
};

export function RunPicker(props: RunPickerProps) {
	if (props.options.length === 0 && props.allowUnsorted !== true) {
		return <Text color="secondary">Upload a log before linking this video.</Text>;
	}
	return <RunList {...props} />;
}

function RunList({ options, value, onChange, allowUnsorted = false }: RunPickerProps) {
	const [query, setQuery] = useState('');
	const [active, setActive] = useState(-1);
	const id = useId();
	const viewport = useRef<HTMLDivElement>(null!);
	// Virtual scrolling ignores CSS scroll padding. Leave the active run clear of the date and both fades.
	const { height = 0 } = useResizeObserver({ ref: viewport });
	const fade = Math.min(height * 0.12, 40);
	const input = useRef<HTMLInputElement>(null);
	const search = query.trim().toLowerCase();
	const shown = search ? options.filter((option) => option.search.includes(search)) : options;
	const selected = options.find((option) => option.value === value);
	const dayAt = (index: number) => shown[index]!.day !== shown[index - 1]?.day;
	// react-doctor-disable-next-line react-hooks-js/incompatible-library -- The virtualizer manages its own scroll state.
	const virtualizer = useVirtualizer({
		count: shown.length,
		getScrollElement: () => viewport.current,
		estimateSize: (index) => (dayAt(index) ? dayHeight + runHeight : runHeight),
		getItemKey: (index) => shown[index]!.value,
		scrollPaddingStart: dayHeight + fade,
		scrollPaddingEnd: fade,
		overscan: 4,
		useFlushSync: false,
		rangeExtractor: (range) => {
			const indexes = defaultRangeExtractor(range);
			if (active >= 0 && active < range.count && !indexes.includes(active)) {
				indexes.push(active);
			}
			return indexes;
		},
	});
	const [initialIndex] = useState(() => options.findIndex((option) => option.value === value));
	useLayoutEffect(() => {
		if (initialIndex >= 0) {
			virtualizer.scrollToIndex(initialIndex, { align: 'center' });
		}
	}, [initialIndex, virtualizer]);
	const rows = virtualizer.getVirtualItems();
	const first = rows.find((row) => row.end > (virtualizer.scrollOffset ?? 0) + dayHeight);
	const choose = (run: string) => {
		onChange(run);
		if (!window.matchMedia('(pointer: coarse)').matches) {
			input.current?.focus({ preventScroll: true });
		}
	};
	return (
		<VStack gap={2}>
			<TextInput
				label="Run"
				ref={input}
				role="combobox"
				aria-expanded
				aria-controls={id}
				aria-activedescendant={shown[active] ? `${id}-${active}` : undefined}
				startIcon="search"
				hasClear
				placeholder="Search by match, date, or log name"
				width="100%"
				value={query}
				onChange={(text) => {
					setQuery(text);
					setActive(-1);
					virtualizer.scrollToOffset(0);
				}}
				onKeyDown={(event) => {
					if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) {
						return;
					}
					const available = height - dayHeight - 2 * fade;
					const page = Math.max(1, Math.floor(available / runHeight));
					let next = active < 0 && selected ? shown.indexOf(selected) : active;
					switch (event.key) {
						case 'ArrowDown':
							next++;
							break;
						case 'ArrowUp':
							next = next < 0 ? shown.length - 1 : next - 1;
							break;
						case 'PageDown':
							next += page;
							break;
						case 'PageUp':
							next -= page;
							break;
						case 'Home':
							if (next < 0) {
								return;
							}
							next = 0;
							break;
						case 'End':
							if (next < 0) {
								return;
							}
							next = shown.length - 1;
							break;
						case 'Enter': {
							const option = shown[active] ?? (shown.length === 1 ? shown[0] : undefined);
							if (option) {
								event.preventDefault();
								choose(option.value);
							}
							return;
						}
						default:
							return;
					}
					event.preventDefault();
					if (shown.length > 0) {
						next = Math.max(0, Math.min(next, shown.length - 1));
						setActive(next);
						// The first run includes its date. On short screens, keep the run itself in view.
						const align = dayAt(next) && available < dayHeight + runHeight ? 'end' : 'auto';
						virtualizer.scrollToIndex(next, { align });
					}
				}}
			/>
			{selected && search !== '' && !shown.includes(selected) && (
				<Text type="supporting">Selected {selected.label}</Text>
			)}
			{allowUnsorted && (
				<button
					type="button"
					{...stylex.props(styles.option, value === unsorted && styles.selected)}
					aria-pressed={value === unsorted}
					onClick={() => choose(unsorted)}
				>
					<Text>Unsorted</Text>
					<Text type="supporting" color="secondary">
						Link later
					</Text>
					{value === unsorted && <Icon icon={CheckIcon} size="sm" />}
				</button>
			)}
			<div
				ref={viewport}
				data-scroll-fade="viewport"
				{...stylex.props(styles.viewport)}
				role="listbox"
				id={id}
				aria-label="Runs"
			>
				{shown.length === 0 && (
					<Text color="secondary">{options.length > 0 ? 'No runs found' : 'No runs available'}</Text>
				)}
				<div {...stylex.props(styles.list)} style={{ height: virtualizer.getTotalSize() }}>
					{first && (
						<div aria-hidden="true" {...stylex.props(styles.day, styles.sticky)}>
							<Text type="supporting" color="secondary" weight="semibold">
								{shown[first.index]!.day}
							</Text>
						</div>
					)}
					{rows.map(({ index, start, key }) => {
						const option = shown[index]!;
						const { time, match, run, day, cameras } = option;
						const checked = option.value === value;
						return (
							<div key={key} {...stylex.props(styles.row)} style={{ transform: `translateY(${start}px)` }}>
								{dayAt(index) && (
									<div aria-hidden="true" {...stylex.props(styles.day)}>
										<Text type="supporting" color="secondary" weight="semibold">
											{first?.index === index ? null : day}
										</Text>
									</div>
								)}
								<button
									type="button"
									tabIndex={-1}
									{...stylex.props(styles.option, active === index && styles.active, checked && styles.selected)}
									role="option"
									id={`${id}-${index}`}
									aria-selected={checked}
									aria-label={option.label}
									title={option.label}
									aria-posinset={index + 1}
									aria-setsize={shown.length}
									onClick={() => {
										setActive(index);
										choose(option.value);
									}}
								>
									<StackItem size="fill">
										<HStack gap={3} vAlign="center">
											{run.start ? <Text xstyle={styles.time}>{time}</Text> : <Text maxLines={1}>{time}</Text>}
											{match !== undefined && (
												<Text weight="semibold" maxLines={1}>
													{match}
												</Text>
											)}
											{cameras && (
												<Text color="secondary" type="supporting" maxLines={1}>
													{cameras}
												</Text>
											)}
										</HStack>
									</StackItem>
									{run.duration !== undefined && (
										<Text type="supporting" color="secondary">
											{formatRoughDuration(run.duration * 1_000_000)}
										</Text>
									)}
									{checked && <Icon icon={CheckIcon} size="sm" />}
								</button>
							</div>
						);
					})}
				</div>
			</div>
		</VStack>
	);
}
