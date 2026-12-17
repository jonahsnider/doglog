import { isAngleAxis } from '@doglog/dashboards/three/project-schema';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
// Fields the Robot editor's inspector edits a robot's config with, each change committed once, so it's one step to undo
import { Button } from '@astryxdesign/core/Button';
import { ExpressionInput } from '@/robot-editor/expression-input';
import { TextInput } from '@astryxdesign/core/TextInput';
import { spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import CheckIcon from 'lucide-react/icons/check';
import { type ReactNode, useState } from 'react';
import { isEnterKey } from '@/lib/keyboard';
import { round } from '@/robot-editor/part-edits';
import type { Transform } from '@/three/poses';

const styles = stylex.create({
	// The menu button's height is kept out of the section's spacing
	header: { height: typeScaleVars['--text-label-leading'] },
	grid: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: spacingVars['--spacing-1-5'] },
	pair: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: spacingVars['--spacing-1-5'] },
	// Each as wide as its content, sharing what's left
	fitted: { gridTemplateColumns: 'auto auto' },
});

export function InspectorSection({
	title,
	actions,
	children,
}: {
	title: string;
	/** Beside the title, ex. a menu button */
	actions?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section>
			<VStack gap={2} padding={3}>
				<HStack vAlign="center" hAlign="between" gap={2} xstyle={styles.header}>
					<Text as="h3" type="label" weight="semibold">
						{title}
					</Text>
					{actions}
				</HStack>
				{children}
			</VStack>
			<Divider />
		</section>
	);
}

export function InspectorNote({ children }: { children: ReactNode }) {
	return (
		<Text as="p" type="supporting" color="secondary">
			{children}
		</Text>
	);
}

/** Two fields side by side, half as wide each, or with `fitted`, as wide as their content, ex. buttons that show a check */
export function FieldPair({ children, fitted = false }: { children: ReactNode; fitted?: boolean }) {
	return <div {...stylex.props(styles.pair, fitted && styles.fitted)}>{children}</div>;
}

/** A text field that commits its text when it loses focus or Enter is pressed, and goes back to `value` on Escape */
export function CommitTextInput({
	label,
	value,
	onCommit,
	placeholder,
	validate,
}: {
	label: string;
	value: string;
	onCommit: (value: string) => void;
	placeholder?: string;
	/** Says what's wrong with text that can't be committed */
	validate?: (value: string) => string | undefined;
}) {
	const [text, setText] = useState<string>();
	const shown = text ?? value;
	const error = text === undefined ? undefined : validate?.(text);
	const commit = () => {
		if (text !== undefined && text !== value && validate?.(text) === undefined) {
			onCommit(text);
		}
		setText(undefined);
	};
	return (
		<TextInput
			label={label}
			size="sm"
			width="100%"
			value={shown}
			placeholder={placeholder}
			status={error === undefined ? undefined : { type: 'error', message: error }}
			onChange={setText}
			onBlur={commit}
			onKeyDown={(event) => {
				if (isEnterKey(event)) {
					commit();
				} else if (event.key === 'Escape') {
					setText(undefined);
				}
			}}
		/>
	);
}

const axes = [
	{ key: 'x', label: 'X (m)', step: 0.01 },
	{ key: 'y', label: 'Y (m)', step: 0.01 },
	{ key: 'z', label: 'Z (m)', step: 0.01 },
	{ key: 'roll', label: 'Roll (°)', step: 1 },
	{ key: 'pitch', label: 'Pitch (°)', step: 1 },
	{ key: 'yaw', label: 'Yaw (°)', step: 1 },
] as const;

/** A transform's position and rotation as number fields, leaving out values that are 0 */
export function TransformFields({
	value,
	onChange,
}: {
	value: Transform | undefined;
	onChange: (value: Transform) => void;
}) {
	return (
		<div {...stylex.props(styles.grid)}>
			{axes.map(({ key, label, step }) => (
				<ExpressionInput
					key={key}
					label={label}
					unit={isAngleAxis(key) ? 'deg' : 'm'}
					step={step}
					value={value?.[key] ?? 0}
					// Left out of the config when it's 0
					onChange={(next) => onChange({ ...value, [key]: next === 0 ? undefined : round(next) })}
				/>
			))}
		</div>
	);
}

/** A button that shows its action is done with a check when it wouldn't change anything */
export function ActionButton({
	label,
	done,
	isDisabled,
	tooltip,
	onClick,
}: {
	label: string;
	done: boolean;
	isDisabled?: boolean;
	tooltip?: string;
	onClick: () => void;
}) {
	return (
		<Button
			label={label}
			size="sm"
			icon={done ? <CheckIcon /> : undefined}
			isDisabled={isDisabled}
			tooltip={tooltip}
			onClick={onClick}
		/>
	);
}
