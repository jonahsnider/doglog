import { Switch } from '@astryxdesign/core/Switch';
import { TextInput } from '@astryxdesign/core/TextInput';
import { colorVars, spacingVars, typographyVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useLayoutEffect, useRef, useState } from 'react';
import { Notes } from './notes';
import { inferUnit } from '@doglog/dashboards/data/units';
import { roundText } from '@/tuning/expression';
import { tunableStyles } from '@/tuning/tunable-styles';
import {
	defaultValue,
	type Draft,
	isExpression,
	formatTunableValue,
	parseTunableValue,
	sameTunableValue,
	shownDraft,
	type Tunable,
	type TunableScalar,
	type TunableValue,
} from '@/tuning/tunables';
import './tuning.css';

/** The tuning widget's staged values and drafts, and how to change them */
export type Editing = {
	applied: Readonly<Record<string, TunableValue | undefined>>;
	restore: (tunable: Tunable, value: TunableValue) => void;
	staged: Readonly<Record<string, TunableValue>>;
	/** Staged values the robot's value changed under since they were staged */
	stale: ReadonlySet<string>;
	drafts: Readonly<Record<string, Draft>>;
	/** Values before they were last applied, in this live session */
	previous: Readonly<Record<string, TunableValue>>;
	/** Type in a value's fields, `undefined` unstages it */
	edit: (tunable: Tunable, draft: Draft | undefined) => void;
	/** Replace what's typed with the values it stands for, ex. `10 + 1` with `11`, see `committedDraft()` */
	commit: (tunable: Tunable) => void;
};

const styles = stylex.create({
	warning: { color: colorVars['--color-text-warning'] },
	switch: { justifySelf: 'end' },
	field: {
		fontFamily: typographyVars['--font-family-code'],
		fontVariantNumeric: 'tabular-nums',
	},
	// Staged values stand out from what the robot has
	changed: { borderColor: colorVars['--color-accent'] },
	scalarRow: {
		display: 'grid',
		alignItems: 'center',
		columnGap: spacingVars['--spacing-2'],
		gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 0.7fr) minmax(0, 0.8fr) minmax(0, 1fr)',
	},
	number: { textAlign: 'end', minWidth: 0 },
	action: {
		textAlign: 'end',
		maxWidth: '100%',
		textDecorationLine: { default: null, ':hover': 'underline' },
		cursor: 'pointer',
	},
	header: { color: colorVars['--color-text-secondary'] },
	note: {
		gridColumn: '1 / -1',
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'end',
		gap: spacingVars['--spacing-2'],
	},
	applied: { color: colorVars['--color-text-primary'] },
	body: { fontFamily: typographyVars['--font-family-body'] },
	link: { color: colorVars['--color-accent'] },
	fieldCell: { minWidth: 0, textAlign: 'end' },
});

/**
 * The field of a value, or of one of an array's elements, its number rounded until it's focused. `onFocused` focuses
 * it as it's shown.
 */
export function ValueField({
	tunable,
	editing,
	label,
	text,
	value,
	changed,
	onTextChange,
	onFocused,
	placeholder,
}: {
	tunable: Tunable;
	editing: Editing;
	label: string;
	text: string;
	value: TunableScalar | undefined;
	changed: boolean;
	onTextChange: (text: string) => void;
	onFocused?: (() => void) | undefined;
	/** The value in the robot's code, see `defaultValue()` */
	placeholder: string;
}) {
	const [focused, setFocused] = useState(false);
	const empty =
		!focused &&
		!tunable.array &&
		!changed &&
		value !== undefined &&
		!isExpression(tunable, text, value) &&
		tunable.scalarType !== 'boolean';
	// Tabbing in selects the rounded number, the whole number is selected once it's shown so typing replaces it
	const selectWhenShown = useRef<HTMLInputElement>(null);
	useLayoutEffect(() => {
		if (focused) {
			selectWhenShown.current?.select();
		}
		selectWhenShown.current = null;
	}, [focused]);
	if (tunable.scalarType === 'boolean') {
		return (
			<div {...stylex.props(styles.switch)}>
				<Switch
					label={label}
					isLabelHidden
					size="sm"
					value={value === true}
					isDisabled={!tunable.mutable}
					onChange={(checked) => onTextChange(String(checked))}
				/>
			</div>
		);
	}
	return (
		<TextInput
			ref={
				onFocused &&
				((element) => {
					element?.focus();
					onFocused();
				})
			}
			label={label}
			isLabelHidden
			size="sm"
			width="100%"
			status={value === undefined ? { type: 'error', message: 'Invalid value' } : undefined}
			statusVariant="tooltip"
			placeholder={empty ? '' : placeholder}
			isDisabled={!tunable.mutable}
			hasSpellCheck={false}
			containerXstyle={styles.field}
			// An invalid value shows as invalid instead
			controlXstyle={changed && value !== undefined && styles.changed}
			data-tunable-field
			value={empty ? '' : focused || tunable.scalarType === 'string' ? text : roundText(text)}
			onChange={onTextChange}
			onFocus={(event) => {
				const input = event.target;
				if (!(input instanceof HTMLInputElement)) {
					return;
				}
				const selectedAll = input.selectionStart === 0 && input.selectionEnd === input.value.length;
				selectWhenShown.current = selectedAll ? input : null;
				setFocused(true);
			}}
			onBlur={() => {
				setFocused(false);
				editing.commit(tunable);
			}}
			onKeyDown={(event) => {
				if (event.key === 'Enter') {
					editing.commit(tunable);
				} else if (event.key === 'Escape') {
					editing.edit(tunable, undefined);
				}
			}}
		/>
	);
}

export function ScalarHeader() {
	return (
		<div {...stylex.props(tunableStyles.row, styles.scalarRow, styles.header)}>
			<span>Name</span>
			<span {...stylex.props(styles.number)}>Code</span>
			<span {...stylex.props(styles.number)}>Applied</span>
			<span {...stylex.props(styles.number)}>New</span>
		</div>
	);
}

export function RestoreValue({
	tunable,
	editing,
	value,
	previous = false,
}: {
	tunable: Tunable;
	editing: Editing;
	value: TunableValue | undefined;
	previous?: boolean;
}) {
	const text = value === undefined ? '—' : formatTunableValue(value, { rounded: true }) || '""';
	const label = tunable.array ? (
		previous ? (
			'Previous'
		) : (
			'Code'
		)
	) : previous ? (
		<>
			<span {...stylex.props(styles.body)}>Was</span> {text}
		</>
	) : (
		text
	);
	if (!tunable.mutable || value === undefined) {
		return <span {...stylex.props(tunableStyles.code, tunableStyles.truncate, styles.number)}>{label}</span>;
	}
	const title = `Stage ${previous ? 'previous' : 'code'} value for ${tunable.label} (${JSON.stringify(value)})`;
	return (
		<button
			type="button"
			{...stylex.props(
				tunableStyles.code,
				tunableStyles.truncate,
				styles.action,
				(previous || !sameTunableValue(value, editing.applied[tunable.entry.name])) && styles.link,
			)}
			title={title}
			aria-label={title}
			onClick={() => editing.restore(tunable, value)}
		>
			{label}
		</button>
	);
}

export function ScalarRow({ tunable, editing }: { tunable: Tunable; editing: Editing }) {
	const { name } = tunable.entry;
	const { staged, drafts, previous } = editing;
	const current = editing.applied[tunable.entry.name];
	const isStaged = name in staged;
	const shown = isStaged ? staged[name] : current;
	const draft = shownDraft(tunable, drafts[name], shown);
	const text = typeof draft === 'string' ? draft : formatTunableValue(shown);
	const value = parseTunableValue(tunable, text);
	const unit =
		tunable.scalarType === 'string' || tunable.scalarType === 'boolean' ? undefined : inferUnit(tunable.entry);
	const applied = formatTunableValue(current, { rounded: true });
	const stale = editing.stale.has(name);
	const expression = isExpression(tunable, text, value);
	return (
		<div {...stylex.props(tunableStyles.row, styles.scalarRow)}>
			<span title={name} {...stylex.props(tunableStyles.truncate)}>
				{tunable.label}
				{unit && ` (${unit.label})`}
			</span>
			<RestoreValue tunable={tunable} editing={editing} value={defaultValue(tunable)} />
			<span
				title={JSON.stringify(current)}
				{...stylex.props(
					tunableStyles.code,
					tunableStyles.truncate,
					styles.number,
					styles.applied,
					stale && styles.warning,
				)}
			>
				{current === undefined ? '—' : applied || '""'}
			</span>
			<div {...stylex.props(styles.fieldCell)}>
				<ValueField
					tunable={tunable}
					editing={editing}
					label={tunable.label}
					text={text}
					value={value}
					changed={isStaged}
					placeholder={formatTunableValue(defaultValue(tunable))}
					onTextChange={(next) => editing.edit(tunable, next)}
				/>
			</div>
			{(expression || stale || name in previous) && (
				<div {...stylex.props(styles.note)}>
					<Notes
						xstyle={tunableStyles.code}
						notes={[
							expression && { text: `= ${formatTunableValue(value, { rounded: true })}` },
							stale && { text: 'Changed since staged', warning: true },
						]}
					/>
					{name in previous && <RestoreValue tunable={tunable} editing={editing} value={previous[name]} previous />}
				</div>
			)}
		</div>
	);
}
