import './native-stand-in.css';
import type { Pane } from '@doglog/dashboards/panes/layout';
import type { NativeLook, SymbolImage } from '@/panes/native-zoom';
import { nativePaneTitle } from '@/panes/native-title';
import { LayoutDashboardIcon } from '@/widgets/icons';
import { allWidgetTypes, getWidgetType } from '@/widgets/registry';

// Material's icons, which Android's buttons use
const materialIcons = {
	options:
		'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z',
	zoom: 'M21 11V3h-8l3.29 3.29-10 10L3 13v8h8l-3.29-3.29 10-10z',
	restore:
		'M22 3.41 16.71 8.7 20 12h-8V4l3.29 3.29L20.59 2 22 3.41zM3.41 22l5.29-5.29L12 20v-8H4l3.29 3.29L2 20.59 3.41 22z',
};

/** The system's icons are images, so they take the color of the text around them as a mask */
function SystemSymbol({ symbol }: { symbol: SymbolImage }) {
	return (
		<span
			className="stand-in-symbol"
			style={{ width: symbol.width, height: symbol.height, maskImage: `url(${symbol.src})` }}
		/>
	);
}

function ButtonIcon({ look, icon }: { look: NativeLook; icon: keyof typeof materialIcons }) {
	const symbol = look.symbols?.[icon];
	return (
		<span className="stand-in-button">
			{symbol ? (
				<SystemSymbol symbol={symbol} />
			) : (
				<svg viewBox="0 0 24 24" width={24} height={24} fill="currentColor">
					<path d={materialIcons[icon]} />
				</svg>
			)}
		</span>
	);
}

function Header({ pane, look }: { pane: Pane; look: NativeLook }) {
	const type = getWidgetType(pane.widget!.type);
	const Icon = type?.icon ?? LayoutDashboardIcon;
	return (
		<div className="stand-in-header">
			<Icon className="stand-in-icon" />
			<span className="stand-in-title">{nativePaneTitle(pane.widget)}</span>
			{type?.options !== undefined && type.options.length > 0 && <ButtonIcon look={look} icon="options" />}
			<ButtonIcon look={look} icon={look.zoomed ? 'restore' : 'zoom'} />
		</div>
	);
}

type Scroll = (element: HTMLElement | null) => void;

function AddWidget({ look, scroll }: { look: NativeLook; scroll: Scroll }) {
	return (
		// iOS scrolls the heading too, Android only the widgets
		<div ref={scroll} className="stand-in-picker">
			<div className="stand-in-heading">Add widget</div>
			<div
				ref={scroll}
				className="stand-in-grid"
				style={look.oneColumn === true ? { gridTemplateColumns: 'minmax(0, 1fr)' } : undefined}
			>
				{allWidgetTypes.map(({ id, name, icon: Icon }) => (
					<div key={id} className="stand-in-choice">
						<Icon width={24} height={24} />
						<span>{name}</span>
					</div>
				))}
			</div>
		</div>
	);
}

function textSizes(sizes: NonNullable<NativeLook['sizes']>) {
	return Object.fromEntries(
		(['header', 'label', 'notes', 'heading'] as const).flatMap((name) => {
			const text = sizes[name];
			return text
				? [
						[`--${name}-size`, `${text.size}px`],
						[`--${name}-line`, `${text.line}px`],
						[`--${name}-spacing`, `${text.spacing}px`],
					]
				: [];
		}),
	);
}

/**
 * Draws what the native apps show over a pane, exactly where they do: a widget's header, notes, or an empty pane.
 * It takes over while the pane slides, so everything in it moves together. Keep it matching `DashboardViewer.swift` and
 * `Dashboards.kt`.
 */
export function NativeStandIn({ pane, look, locked }: { pane: Pane; look: NativeLook; locked: boolean }) {
	const shown = look.panes[pane.id];
	const style = {
		'--stand-in-accent': look.accent,
		'--stand-in-header': look.header,
		color: look.text,
		'--stand-in-card': look.card,
		'--stand-in-icon': `${look.sizes?.icon ?? 20}px`,
		...(look.sizes && textSizes(look.sizes)),
	};
	// The browser limits it to the content, as the apps do when a pane grows
	const scroll: Scroll = (element) => {
		if (element) {
			element.scrollTop = shown?.scroll ?? 0;
		}
	};
	return (
		<div aria-hidden className="native-stand-in" style={style}>
			{pane.widget?.type === 'notepad' ? (
				<div ref={scroll} className="stand-in-notes">
					{shown?.notes ?? look.notes}
				</div>
			) : pane.widget ? (
				<Header pane={pane} look={look} />
			) : locked ? (
				<div className="stand-in-picker stand-in-locked">
					{look.symbols && <SystemSymbol symbol={look.symbols.lock} />}
					Empty pane
				</div>
			) : (
				<AddWidget look={look} scroll={scroll} />
			)}
		</div>
	);
}
