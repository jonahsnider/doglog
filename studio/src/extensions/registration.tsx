import * as z from 'zod';
import { extensionOptions } from './options';
import { Icon } from '@astryxdesign/core/Icon';
import BlocksIcon from 'lucide-react/icons/blocks';
import { useDragOperation } from '@dnd-kit/react';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { strFromU8 } from 'fflate';
import { lookup } from 'mrmime';
import { CollapsibleLegend } from '@/widgets/legend/collapsible-legend';
import { Legend } from '@/widgets/legend/legend';
import { entryKinds } from '@doglog/dashboards/data/entry-kind';
import { findPane } from '@doglog/dashboards/panes/layout';
import { pickedOption } from '@doglog/dashboards/widgets/options';
import { useRef } from 'react';
import { supportsExtensions } from '@/embed/mode';
import type { WidgetType, WidgetProps } from '@/widgets/widget-type';
import { ExtensionFrame } from './frame';
import { extensionFiles, getExtensions, useExtensions, type Extension } from './manager';
import type { ExtensionWidget } from './manifest';

const stateOption = {
	id: 'extensionState',
	schema: z.string(),
	label: 'Widget state',
	description: 'Saved widget state',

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
		options: Object.values(extensionOptions(widget)),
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
const registrations = new WeakMap<Extension, ReadonlyMap<ExtensionWidget, WidgetType>>();

function registeredWidgets(extension: Extension) {
	let types = registrations.get(extension);
	if (!types) {
		types = new Map(extension.manifest.widgets.map((widget) => [widget, registerWidget(extension, widget)]));
		registrations.set(extension, types);
	}
	return types;
}

/** The type behind a page, including page-only widgets that dashboards can't use */
export function pageWidgetType(extension: Extension, widget: ExtensionWidget): WidgetType {
	return registeredWidgets(extension).get(widget)!;
}

export function extensionWidgets(extensions: readonly Extension[]): readonly WidgetType[] {
	if (!supportsExtensions) {
		return [];
	}
	return extensions.flatMap((extension) =>
		extension.active
			? [...registeredWidgets(extension)].flatMap(([widget, type]) => (widget.pageOnly === true ? [] : [type]))
			: [],
	);
}

export function getExtensionWidgets(): readonly WidgetType[] {
	return extensionWidgets(getExtensions());
}

export function useExtensionWidgets(): readonly WidgetType[] {
	return extensionWidgets(useExtensions());
}
