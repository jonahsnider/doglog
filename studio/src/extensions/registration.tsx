import { Icon } from '@astryxdesign/core/Icon';
import BlocksIcon from 'lucide-react/icons/blocks';
import { useDragOperation } from '@dnd-kit/react';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { strFromU8 } from 'fflate';
import { lookup } from 'mrmime';
import { CollapsibleLegend } from '@/widgets/legend/collapsible-legend';
import { Legend } from '@/widgets/legend/legend';
import { Field } from '@astryxdesign/core/Field';
import { HStack } from '@astryxdesign/core/Layout';
import { Code } from '@astryxdesign/core/Code';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { TextInput } from '@astryxdesign/core/TextInput';
import { entryKinds } from '@doglog/dashboards/data/entry-kind';
import { findPane } from '@doglog/dashboards/panes/layout';
import { pickedOption } from '@doglog/dashboards/widgets/options';
import { useId, useRef } from 'react';
import { supportsExtensions } from '@/embed/mode';
import type { WidgetType, WidgetOption, OptionControlProps, WidgetProps } from '@/widgets/widget-type';
import { ExtensionFrame } from './frame';
import { extensionFiles, getExtensions, useExtensions, type Extension } from './manager';
import type { ExtensionWidget } from './manifest';

type Option = NonNullable<ExtensionWidget['options']>[string];

function extensionOption(id: string, option: Option): WidgetOption {
	const label = option.name;
	if (option.type === 'boolean') {
		return {
			id,
			label,
			kind: 'choice',
			choices: [
				{ id: 'false', label: 'Off' },
				{ id: 'true', label: 'On' },
			],
			default: String(option.default ?? false),
		};
	}
	if (option.type === 'select') {
		const choices = option.choices.map((value) => ({ id: value, label: value }));
		return {
			id,
			label,
			kind: 'choice',
			choices,
			dropdown: true,
			default: option.default ?? choices[0]!.id,
		};
	}
	const text = { id, label, kind: 'text' as const, description: label };
	if (option.type === 'number') {
		const initial = Math.min(option.max ?? Infinity, Math.max(option.min ?? -Infinity, 0));
		return {
			...text,
			default: String(option.default ?? initial),
			pattern: /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/iu,
			control: ({ disabled, values, setOption }) => (
				<NumberInput
					label={label}
					size="sm"
					width="100%"
					isReadOnly={disabled}
					min={option.min}
					max={option.max}
					value={Number(values[id])}
					onChange={(value) => setOption(id, String(value))}
				/>
			),
		};
	}
	if (option.type === 'color') {
		return {
			...text,
			default: option.default ?? '#000000',
			pattern: /^#[\da-f]{6}$/iu,
			control: function ColorControl({ values, setOption }: OptionControlProps) {
				const input = useId();
				return (
					<Field label={label} inputID={input}>
						<HStack gap={3} vAlign="center">
							<input
								id={input}
								type="color"
								value={values[id]}
								onChange={(event) => setOption(id, event.currentTarget.value)}
							/>
							<Code color="secondary">{values[id]}</Code>
						</HStack>
					</Field>
				);
			},
		};
	}
	return {
		...text,
		default: option.default ?? '',
		pattern: /[\s\S]*/u,
		control: ({ disabled, values, setOption }) => (
			<TextInput
				label={label}
				size="sm"
				width="100%"
				isReadOnly={disabled}
				value={values[id] ?? ''}
				onChange={(value) => setOption(id, value)}
			/>
		),
	};
}

const stateOption = {
	id: 'extensionState',
	kind: 'text',
	label: 'Widget state',
	description: 'Saved widget state',
	pattern: /[\s\S]*/u,
	default: '',
} as const;

function widgetIcon(extension: Extension, widget: ExtensionWidget): WidgetType['icon'] {
	if (widget.icon === undefined) {
		return BlocksIcon;
	}
	const path = widget.icon.replace(/^\.\//u, '');
	const mime = lookup(path);
	if (mime === undefined || !mime.startsWith('image/')) {
		return BlocksIcon;
	}
	let href: string;
	if (extension.source === 'development') {
		href = new URL(path, extension.baseUrl).href;
	} else {
		const file = extensionFiles(extension.key)[path];
		if (!file) {
			return BlocksIcon;
		}
		href = `data:${mime};base64,${btoa(strFromU8(file, true))}`;
	}
	// Keep extension SVGs in image context so their scripts can't run in Studio.
	return (props) => (
		<svg {...props} viewBox="0 0 24 24">
			<image href={href} width="24" height="24" />
		</svg>
	);
}

const styles = stylex.create({
	body: { position: 'relative', display: 'flex', flexDirection: 'column', height: '100%' },
	frame: { flex: 1, minHeight: 0 },
	dragging: { pointerEvents: 'none' },
	legend: { top: 'auto', bottom: '1.75rem' },
	legendContent: { padding: spacingVars['--spacing-2'] },
});

function registerWidget(extension: Extension, widget: ExtensionWidget): WidgetType {
	const bindings = Object.entries(widget.bindings ?? {});
	const defaults = bindings.flatMap(([, binding]) => binding.default ?? []);
	return {
		id: `${extension.manifest.id}/${widget.id}`,
		name: widget.name,
		description: widget.description,
		icon: widgetIcon(extension, widget),
		accepts: bindings.length === 0 ? [] : entryKinds.filter((kind) => kind !== 'unsupported'),
		roles: (entry) =>
			bindings.flatMap(([id, binding]) =>
				binding.type === entry.type || binding.type === entry.kind || binding.type === 'any'
					? [{ id, label: binding.name, single: binding.multiple !== true }]
					: [],
			),
		inferRole: (roles, earlier, entry) => {
			const unused = roles.filter(({ id }) => !earlier.some((binding) => binding.role?.id === id));
			return unused.find(({ id }) => widget.bindings?.[id]?.default === entry.name) ?? unused[0] ?? roles[0];
		},
		defaultEntryNames: defaults,
		options: Object.entries(widget.options ?? {}).map(([id, option]) => extensionOption(id, option)),
		rendersEmpty: true,
		component: function ExtensionRenderer(props: WidgetProps) {
			// Keep drag events in Studio while the pointer crosses the iframe.
			const { source } = useDragOperation();
			const widgetRef = useRef<HTMLDivElement>(null!);
			const saved = pickedOption(findPane(props.layout, props.paneId)?.widget, stateOption);
			return (
				<div ref={widgetRef} {...stylex.props(styles.body)}>
					<div {...stylex.props(styles.frame, source && styles.dragging)}>
						<ExtensionFrame
							{...props}
							bindings={props.bindings.filter((binding) => !binding.hidden)}
							extension={extension}
							widget={widget}
							options={saved === undefined ? props.options : { ...props.options, extensionState: saved }}
						/>
					</div>
					<CollapsibleLegend
						widgetRef={widgetRef}
						count={props.bindings.length}
						previewStyle={styles.legend}
						contentStyle={styles.legendContent}
					>
						<Legend
							items={props.bindings.map((binding) => ({
								binding,
								dimmed: !binding.entry,
								icon: <Icon icon={BlocksIcon} size="sm" />,
								...(binding.entry && !binding.role && { error: 'No available binding' }),
							}))}
						/>
					</CollapsibleLegend>
				</div>
			);
		},
	};
}

// Keep component identities stable across dashboard edits so a state change doesn't reload the iframe.
const registrations = new WeakMap<Extension, readonly WidgetType[]>();

export function extensionWidgets(extensions: readonly Extension[]): readonly WidgetType[] {
	if (!supportsExtensions) {
		return [];
	}
	return extensions.flatMap((extension) => {
		if (!extension.active) {
			return [];
		}
		let types = registrations.get(extension);
		if (!types) {
			types = extension.manifest.widgets.map((widget) => registerWidget(extension, widget));
			registrations.set(extension, types);
		}
		return types;
	});
}

export function getExtensionWidgets(): readonly WidgetType[] {
	return extensionWidgets(getExtensions());
}

export function useExtensionWidgets(): readonly WidgetType[] {
	return extensionWidgets(useExtensions());
}
