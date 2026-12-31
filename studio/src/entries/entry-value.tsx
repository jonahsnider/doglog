import { iconStyles } from '../components/icon.stylex';
import { Icon } from '@astryxdesign/core/Icon';
import { colorVars, spacingVars, typeScaleVars, typographyVars } from '@astryxdesign/core/theme/tokens.stylex';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import * as stylex from '@stylexjs/stylex';
import ClapperboardIcon from 'lucide-react/icons/clapperboard';
import BanIcon from 'lucide-react/icons/ban';
import { Fragment } from 'react';
import { type Entry, getStructSchemas, useDataVersion } from '@/data/data-store';
import { formatRowValue } from '@/data/format-value';
import { embeddedLogFormat, readableEmbeddedLogFormats } from '@/data/samples';
import { colorPreview, formatStructPreview } from '@/entries/struct-preview';
import { useCursorTime } from '@/timeline/timeline';

const styles = stylex.create({
	value: {
		flexShrink: 1,
		minWidth: 0,
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		textAlign: 'right',
		fontFamily: typographyVars['--font-family-code'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
		fontVariantNumeric: 'tabular-nums',
		maxWidth: '7rem',
	},
	color: { display: 'inline-flex', flexShrink: 0, alignItems: 'center', gap: spacingVars['--spacing-1-5'] },
	swatch: (color: string) => ({
		width: spacingVars['--spacing-3'],
		height: spacingVars['--spacing-3'],
		flexShrink: 0,
		borderRadius: spacingVars['--spacing-0-5'],
		backgroundColor: color,
		boxShadow: `inset 0 0 0 1px ${colorVars['--color-border-emphasized']}`,
	}),
	preview: {
		maxWidth: '66.666667%',
	},
	fullWidth: { maxWidth: '100%' },
	muted: {
		color: colorVars['--color-text-secondary'],
	},
});

function EntryValue({ entry, field }: { entry: Entry; field: Entry | undefined }) {
	return <EntryValueAt entry={entry} field={field} time={useCursorTime()} />;
}

/** An entry's value at `time` (µs), like the entry browser shows it */
export function EntryValueAt({
	entry,
	field,
	time,
	isFullWidth = false,
}: {
	entry: Entry;
	field?: Entry | undefined;
	time: number | undefined;
	/** Leaves room for all of it, instead of for the entry's name beside it */
	isFullWidth?: boolean;
}) {
	// Samples and schemas change in place, which React Compiler can't see, so it would keep showing the first value
	'use no memo';
	// Values at the cursor can change as samples arrive, ex. while a log loads
	useDataVersion();
	const schemas = getStructSchemas();
	const preview = time === undefined ? undefined : formatStructPreview(entry, time, schemas);
	const value = time === undefined || preview !== undefined ? undefined : (field ?? entry).samples.valueAt(time);
	const hex = colorPreview((field ?? entry).type, value, schemas);
	if (hex !== undefined) {
		return (
			<span {...stylex.props(styles.value, styles.color, isFullWidth && styles.fullWidth)}>
				{hex}
				<span aria-hidden {...stylex.props(styles.swatch(hex))} />
			</span>
		);
	}
	const { text, count } = formatRowValue(value);

	return (
		<span
			{...stylex.props(
				styles.value,
				preview !== undefined && styles.preview,
				count && styles.muted,
				isFullWidth && styles.fullWidth,
			)}
		>
			{preview?.map(({ label, value: formatted }, index) => (
				<Fragment key={label}>
					{index > 0 ? ' ' : ''}
					<span {...stylex.props(styles.muted)}>{label}=</span>
					{formatted}
				</Fragment>
			)) ?? text}
		</span>
	);
}

const unsupportedLabel = "Unsupported type, can't be shown in widgets";

/**
 * An entry's value at the cursor, or a mark for entries of unsupported types. Embedded logs Studio reads have no mark,
 * their entries are listed under them.
 */
export function EntryRowValue({
	entry,
	field,
	hasChildren,
}: {
	entry: Entry;
	field: Entry | undefined;
	hasChildren: boolean;
}) {
	const shown = field ?? entry;
	if (shown.kind !== 'unsupported') {
		return <EntryValue entry={entry} field={field} />;
	}
	if (shown.video) {
		const hint = 'Choose Log in a Video widget to watch this camera';
		return (
			<Tooltip content={hint}>
				<Icon icon={ClapperboardIcon} color="secondary" size="sm" xstyle={iconStyles.inline} label={hint} />
			</Tooltip>
		);
	}
	const format = embeddedLogFormat(shown.type);
	if (format !== undefined && (hasChildren || readableEmbeddedLogFormats.has(format))) {
		return null;
	}
	const label =
		format === undefined ? unsupportedLabel : `Studio can't read .${format} logs yet, export it to open it elsewhere`;
	return (
		<Tooltip content={label}>
			<Icon icon={BanIcon} color="secondary" size="sm" xstyle={iconStyles.inline} label={label} />
		</Tooltip>
	);
}
