import { ValueControl } from './value-control';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import {
	DropdownMenu,
	DropdownMenuDivider,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
} from '@astryxdesign/core/DropdownMenu';
import { Field } from '@astryxdesign/core/Field';
import { VStack } from '@astryxdesign/core/Layout';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { useEditableDashboards } from '@/embed/options';
import * as stylex from '@stylexjs/stylex';
import SettingsIcon from 'lucide-react/icons/settings';
import { useSelector } from '@tanstack/react-store';
import { type ReactNode, useId, useState, useSyncExternalStore } from 'react';
import { subscribeData, useDataSnapshot } from '@/data/data-store';
import { useMobileLayout } from '@/lib/mobile-layout';
import type { Widget } from '@doglog/dashboards/panes/layout';
import { widgetOptionsPane } from '@/panes/widget-options-handle';
import { inferredOption, optionValues, pickedOption } from '@doglog/dashboards/widgets/options';
import type { OptionMenu, WidgetBinding, WidgetOption, WidgetType } from '@/widgets/widget-type';

/** The Auto choice's value in the controls, no choice has an empty ID */
const auto = '';

const styles = stylex.create({
	// Only the native toolbar receives taps. The popover needs an anchor inside the web view.
	nativeAnchor: {
		display: 'block',
		width: 1,
		height: 1,
		padding: 0,
		borderWidth: 0,
		opacity: 0,
		pointerEvents: 'none',
	},
	// Only disables the controls inside it
	fieldset: { minWidth: 0, margin: 0, padding: 0, borderWidth: 0 },
});

type WidgetOptionsProps = {
	nativeToolbar: boolean;
	paneId: string;
	type: WidgetType;
	widget: Widget | undefined;
	bindings: readonly WidgetBinding[];
	onOptionChange: (id: string, value: string | undefined) => void;
	/** Shows the options without letting them change, for a locked dashboard */
	disabled: boolean;
};

/** The widget options button for a pane toolbar, for widgets with options */
export function WidgetOptions({
	nativeToolbar,
	paneId,
	type,
	widget,
	bindings,
	onOptionChange,
	disabled,
}: WidgetOptionsProps) {
	const editable = useEditableDashboards();
	const { options = [] } = type;
	const mobile = useMobileLayout();
	const values = useDataSnapshot(() => optionValues(type, widget, bindings, mobile));
	const open = useSelector(widgetOptionsPane, (shown) => shown === paneId);
	const setOpen = (next: boolean) => widgetOptionsPane.set(next ? paneId : undefined);
	// The controls mount once it's first opened and stay for its closing animation, since a dashboard mounts every pane's
	// at once
	const [opened, setOpened] = useState(open);
	if (open && !opened) {
		setOpened(true);
	}
	return (
		<Popover
			isOpen={open}
			onOpenChange={setOpen}
			label="Widget options"
			alignment="end"
			width={320}
			padding={nativeToolbar ? 2 : 3}
			content={
				opened && (
					<VStack gap={nativeToolbar ? 2 : 3}>
						{disabled && editable && (
							<Text as="p" size="sm" color="secondary">
								Unlock the dashboard to change its options.
							</Text>
						)}
						{options.map((option) => {
							const value = values[option.id] ?? option.default;
							const onChange = (next: string | undefined) => onOptionChange(option.id, next);
							if ('choices' in option) {
								return option.menu ? (
									<MenuOptionControl
										key={option.id}
										option={option}
										menu={option.menu}
										value={value}
										disabled={disabled}
										onChange={onChange}
									/>
								) : (
									<OptionControl
										key={option.id}
										option={option}
										picked={pickedOption(widget, option)}
										infer={() => inferredOption(option, bindings, values, mobile)}
										disabled={disabled}
										onChange={onChange}
									/>
								);
							}
							if (option.control) {
								return (
									<fieldset key={option.id} disabled={disabled} {...stylex.props(styles.fieldset)}>
										<option.control
											disabled={disabled}
											paneId={paneId}
											values={values}
											setOption={onOptionChange}
											closeOptions={() => setOpen(false)}
										/>
									</fieldset>
								);
							}
							return option.format === 'custom' ? null : (
								<ValueControl key={option.id} option={option} value={value} disabled={disabled} onChange={onChange} />
							);
						})}
					</VStack>
				)
			}
		>
			{nativeToolbar ? (
				<button type="button" tabIndex={-1} aria-hidden="true" {...stylex.props(styles.nativeAnchor)} />
			) : (
				<IconButton
					label="Widget options"
					tooltip="Widget options"
					icon={<Icon icon={SettingsIcon} />}
					variant="ghost"
				/>
			)}
		</Popover>
	);
}

/** An option picked from choices */
type ChoiceOption = Extract<WidgetOption, { choices: readonly unknown[] }>;
function OptionControl({
	option,
	picked,
	infer,
	disabled,
	onChange,
}: {
	option: ChoiceOption;
	picked: string | undefined;
	infer: () => string | undefined;
	disabled: boolean;
	onChange: (value: string | undefined) => void;
}) {
	const inferred = useSyncExternalStore(subscribeData, infer);
	const choices =
		inferred === undefined
			? option.choices
			: [
					{
						id: auto,
						label: `Auto (${option.choices.find((choice) => choice.id === inferred)?.label ?? inferred})`,
					},
					...option.choices,
				];
	const value = picked ?? (inferred === undefined ? option.default : auto);
	const change = (next: string | null) => {
		if (next !== null) {
			onChange(next === auto ? undefined : next);
		}
	};
	// A locked dashboard shows each choice as a read-only value, which stays legible where a disabled segmented control
	// fades its unpicked choices
	if (option.dropdown || disabled) {
		return (
			<Selector
				label={option.label}
				size="sm"
				width="100%"
				options={choices.map(({ id, label }) => ({ value: id, label }))}
				value={value}
				onChange={change}
				isReadOnly={disabled}
			/>
		);
	}

	return (
		<ChoiceField label={option.label}>
			<SegmentedControl label={option.label} size="sm" value={value} onChange={change}>
				{choices.map((choice) => (
					<SegmentedControlItem key={choice.id} value={choice.id} label={choice.label} />
				))}
			</SegmentedControl>
		</ChoiceField>
	);
}

/** A labeled group of choices, whose controls name themselves with the label too */
function ChoiceField({ label, children }: { label: string; children: ReactNode }) {
	const id = useId();
	return (
		<Field label={label} inputID={id} labelID={`${id}-label`} isGroupLabel>
			{children}
		</Field>
	);
}

/** An option whose choices are listed in a menu, with more from the user's files and commands, see `WidgetOption.menu` */
function MenuOptionControl({
	option,
	menu,
	value,
	disabled,
	onChange,
}: {
	option: ChoiceOption;
	menu: OptionMenu;
	value: string;
	disabled: boolean;
	onChange: (value: string | undefined) => void;
}) {
	const label = option.choices.find((choice) => choice.id === value)?.label ?? value;
	if (disabled) {
		return (
			<Selector label={option.label} size="sm" width="100%" options={[{ value, label }]} value={value} isReadOnly />
		);
	}
	return (
		<ChoiceField label={option.label}>
			<DropdownMenu button={{ label, width: '100%', size: 'sm', 'aria-label': `${option.label}: ${label}` }}>
				<DropdownMenuRadioGroup
					label={option.label}
					value={value}
					onChange={(next) => {
						menu.onPick?.(next);
						onChange(next === option.default ? undefined : next);
					}}
				>
					{option.choices.map((choice) => (
						<DropdownMenuRadioItem key={choice.id} value={choice.id} label={choice.label} />
					))}
					<menu.Choices />
				</DropdownMenuRadioGroup>
				<DropdownMenuDivider />
				<menu.Commands value={value} pick={onChange} />
			</DropdownMenu>
		</ChoiceField>
	);
}
