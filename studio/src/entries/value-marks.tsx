import { iconStyles } from '../components/icon.stylex';
import { Code } from '@astryxdesign/core/Code';
import { Icon } from '@astryxdesign/core/Icon';
import { CheckboxIndicator } from '@astryxdesign/core/Indicator';
import { colorVars, typeScaleVars, typographyVars } from '@astryxdesign/core/theme/tokens.stylex';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import BinaryIcon from 'lucide-react/icons/binary';
import BoxIcon from 'lucide-react/icons/box';
import BoxesIcon from 'lucide-react/icons/boxes';
import BracesIcon from 'lucide-react/icons/braces';
import FileArchiveIcon from 'lucide-react/icons/file-archive';
import HashIcon from 'lucide-react/icons/hash';
import ListChecksIcon from 'lucide-react/icons/list-checks';
import ListIcon from 'lucide-react/icons/list';
import ListOrderedIcon from 'lucide-react/icons/list-ordered';
import SigmaIcon from 'lucide-react/icons/sigma';
import SplineIcon from 'lucide-react/icons/spline';
import ToggleRightIcon from 'lucide-react/icons/toggle-right';
import TriangleAlertIcon from 'lucide-react/icons/triangle-exclamation-point';
import TypeIcon from 'lucide-react/icons/type';
import type { LucideIcon } from 'lucide-react/types';
import type { ReactNode } from 'react';
import { TreeItemCheckbox } from '@ui-sdk/react/tree';
import { ComputedEntry } from '@/data/computed-entry';
import { type Entry, useDataVersion } from '@/data/data-store';
import { type EntryKind, formulaType, getEntryKind } from '@doglog/dashboards/data/entry-kind';
import { renamedDevicesStore } from '@/data/device-names';
import { embeddedLogFormat, formatEntryType } from '@/data/samples';
import { knownGroup } from '@/entries/known-groups';
import { entryRowMarker } from './markers.stylex';

const styles = stylex.create({
	mark: {
		display: 'flex',
		flexShrink: 0,
		alignItems: 'center',
		justifyContent: 'center',
		width: 16,
		height: 16,
		color: colorVars['--color-icon-secondary'],
	},
	checkboxIndicator: {
		width: 16,
		height: 16,
	},
	error: {
		color: colorVars['--color-error'],
	},
	formula: {
		display: 'block',
		fontFamily: typographyVars['--font-family-code'],
		whiteSpace: 'pre-wrap',
	},
	device: {
		flexShrink: 0,
		fontFamily: typographyVars['--font-family-code'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
		color: colorVars['--color-text-secondary'],
		whiteSpace: 'nowrap',
	},
	// Gives way to the empty checkbox while its row is hovered or focused
	checkableIcon: {
		display: {
			default: null,
			[stylex.when.ancestor(':hover', entryRowMarker)]: 'none',
			[stylex.when.ancestor(':focus-visible', entryRowMarker)]: 'none',
		},
	},
	emptyCheckbox: {
		display: {
			default: 'none',
			[stylex.when.ancestor(':hover', entryRowMarker)]: 'flex',
			[stylex.when.ancestor(':focus-visible', entryRowMarker)]: 'flex',
		},
	},
});

const kindIcons: Record<EntryKind, LucideIcon> = {
	number: HashIcon,
	boolean: ToggleRightIcon,
	string: TypeIcon,
	struct: BoxIcon,
	'number[]': ListOrderedIcon,
	'boolean[]': ListChecksIcon,
	'string[]': ListIcon,
	'struct[]': BoxesIcon,
	mechanism2d: SplineIcon,
	unsupported: BinaryIcon,
};

/** Icon for an entry type, ex. `#` for `int64` */
export function EntryTypeIcon({ type, className }: { type: string; className?: string | undefined }) {
	let icon: LucideIcon;
	if (type === 'json') {
		icon = BracesIcon;
	} else if (type === formulaType) {
		icon = SigmaIcon;
	} else {
		icon = embeddedLogFormat(type) === undefined ? kindIcons[getEntryKind(type)] : FileArchiveIcon;
	}
	return <Icon icon={icon} size="sm" xstyle={iconStyles.inline} className={className} />;
}

/**
 * Compact icon for an entry's type, with the full type in a tooltip, or a computed entry's formula and why it can't
 * be calculated. Checked and partly checked rows show a checkbox in its place. Unchecked rows show one only while their
 * `group/entry-row` is hovered or focused.
 */
export function TypeMark({ entry, check }: { entry: Entry; check: RowCheck | undefined }) {
	if (entry instanceof ComputedEntry) {
		return <ComputedMark entry={entry} check={check} />;
	}
	return <EntryTypeMark type={entry.type} check={check} />;
}

export function EntryTypeMark({ type, check }: { type: string; check?: RowCheck | undefined }) {
	const label = formatEntryType(type);
	return (
		<Mark tooltip={label} label={`Type: ${label}`} check={check}>
			<EntryTypeIcon type={type} {...stylex.props(check === 'unchecked' && styles.checkableIcon)} />
		</Mark>
	);
}

/** Text with code in backticks, ex. a formula's error */
function WithCode({ text }: { text: string }) {
	return text.split('`').map((part, index) =>
		index % 2 === 1 ? (
			// oxlint-disable-next-line react/no-array-index-key -- Parts of a fixed text
			<Code key={index} size="inherit">
				{part}
			</Code>
		) : (
			part
		),
	);
}

function ComputedMark({ entry, check }: { entry: ComputedEntry; check: RowCheck | undefined }) {
	// Computed entries change in place, which React Compiler can't see
	'use no memo';
	// Inputs can arrive or change after the formula, ex. while a log loads
	useDataVersion();
	const { formula, problem } = entry;
	const icon = problem === undefined ? SigmaIcon : TriangleAlertIcon;
	return (
		<Mark
			tooltip={
				<>
					<span {...stylex.props(styles.formula)}>{formula ?? 'No formula yet'}</span>
					{entry.defined && <span>Defined in this dashboard</span>}
					{problem !== undefined && <WithCode text={problem} />}
				</>
			}
			label={`Computed: ${formula ?? 'no formula yet'}${entry.defined ? '. Defined in this dashboard' : ''}${problem === undefined ? '' : `. ${problem}`}`}
			check={check}
		>
			<Icon
				icon={icon}
				size="sm"
				xstyle={[
					iconStyles.inline,
					problem !== undefined && styles.error,
					check === 'unchecked' && styles.checkableIcon,
				]}
			/>
		</Mark>
	);
}

function Mark({
	tooltip,
	label,
	check,
	children,
}: {
	tooltip: ReactNode;
	label: string;
	check: RowCheck | undefined;
	children: ReactNode;
}) {
	return (
		<Tooltip content={tooltip}>
			<span role="img" aria-label={label} {...stylex.props(styles.mark)}>
				{(check === undefined || check === 'unchecked') && children}
				{check !== undefined && (
					<CheckboxIndicator
						state={check === 'partial' ? 'indeterminate' : check}
						size="sm"
						xstyle={[styles.checkboxIndicator, check === 'unchecked' && styles.emptyCheckbox]}
					/>
				)}
			</span>
		</Tooltip>
	);
}

/** What the edited widget shows from an entry or group */
export type RowCheck = 'checked' | 'partial' | 'unchecked';

/**
 * Binds or unbinds every entry in a group while editing, after its chevron like the checkbox of a group that's also an
 * entry. `sticky` draws it on a pinned copy of the row, outside the tree. Renders nothing without a `check`.
 */
export function GroupCheckbox({ check, sticky = false }: { check: RowCheck | undefined; sticky?: boolean }) {
	if (check === undefined) {
		return null;
	}
	const sx = stylex.props(styles.mark);
	const indicator = (
		<CheckboxIndicator
			state={check === 'partial' ? 'indeterminate' : check}
			size="sm"
			xstyle={styles.checkboxIndicator}
		/>
	);
	return sticky ? (
		<span aria-hidden {...sx}>
			{indicator}
		</span>
	) : (
		<TreeItemCheckbox {...sx}>{indicator}</TreeItemCheckbox>
	);
}

/**
 * What the group at `path` is when it's a known group (see `knownGroup()`), or a renamed HOOT device's model and ID, at
 * the end of its row where entries show their values. Renders nothing for other groups.
 */
export function GroupMark({ path }: { path: string }) {
	const group = knownGroup(path);
	const device = useSelector(renamedDevicesStore, (devices) => devices.get(path));
	if (device) {
		return (
			<Tooltip content={`Named by ${device.robot}`}>
				<span {...stylex.props(styles.device)}>{device.id}</span>
			</Tooltip>
		);
	}
	if (!group) {
		return null;
	}

	const { name, icon } = group;
	return (
		<Tooltip content={name}>
			<span role="img" aria-label={name} {...stylex.props(styles.mark)}>
				<Icon icon={icon} size="sm" xstyle={iconStyles.inline} />
			</span>
		</Tooltip>
	);
}
