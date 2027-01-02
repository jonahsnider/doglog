// What the UI entry and Studio's widget code agree on. Studio implements it, and sends the code when a page first shows
// one of its widgets, so extensions only bundle this.
import { loadRobotModel, openRendererPort, robots } from './client.ts';
import type { Entry, FieldShape, FieldPoint, FieldOverlayDrag, TimeRange } from './protocol.ts';
import type { RobotInfo, RobotModel } from './robots.ts';

/** An entry a widget shows. Without a `source`, it's shown from every visible one. */
export type BoundEntry = {
	readonly name: string;
	readonly source?: string | undefined;
	readonly role?: string | undefined;
	readonly color?: number | undefined;
	readonly hidden?: boolean | undefined;
	readonly ghost?: boolean | undefined;
	readonly robot?: string | undefined;
};
export type WidgetType =
	| 'value'
	| 'graph'
	| 'field'
	| 'robot'
	| 'swerve'
	| 'histogram'
	| 'table'
	| 'console'
	| 'controller'
	| 'leds';
type SourceEntry = { readonly name: Entry['name']; readonly source: string };
type FieldProps = {
	readonly label: string;
	readonly isLabelHidden?: boolean | undefined;
	readonly isDisabled?: boolean | undefined;
};

/** What Studio can draw in an element, by name. Times are in seconds from the start of the displayed timeline. */
export type RendererProps = {
	widget: {
		readonly widget: WidgetType;
		/** The widget's usual entries by default, ex. the console's messages */
		readonly entries?: readonly BoundEntry[] | undefined;
		readonly options?: Readonly<Record<string, string>> | undefined;
		/** Called with every option after the user changes one in the widget, ex. a field's view */
		readonly onOptionsChange?: ((options: Readonly<Record<string, string>>) => void) | undefined;
		readonly interactive?: boolean | undefined;
		/** What a field draws over itself */
		readonly shapes?: readonly FieldShape[] | undefined;
		readonly onShapeClick?: ((id: string, point: FieldPoint) => void) | undefined;
		readonly onFieldClick?: ((point: FieldPoint) => void) | undefined;
		readonly onShapeDrag?: ((drag: Omit<FieldOverlayDrag, 'name'>) => void) | undefined;
	};
	entryIcon: { readonly type: string };
	valueDisplay: { readonly entry: SourceEntry | undefined; readonly time?: number | undefined };
	timeDisplay: { readonly time?: number | undefined };
	entryPicker: FieldProps & {
		readonly value: SourceEntry | undefined;
		readonly source?: string | undefined;
		readonly types?: readonly string[] | undefined;
		readonly placeholder?: string | undefined;
		readonly onChange: (entry: SourceEntry | undefined) => void;
	};
	sourcePicker: FieldProps & { readonly value: string | undefined; readonly onChange: (source: string) => void };
	timeRangePicker: FieldProps & {
		readonly value?: TimeRange | undefined;
		readonly onChange?: ((range: TimeRange) => void) | undefined;
	};
	/** Styles the document like Studio while it's drawn */
	theme: Record<never, never>;
};

/** What a widget with its own time or visible range shows instead of Studio's */
export type LocalTimes = {
	readonly time?: number | undefined;
	readonly onTimeChange?: ((time: number) => void) | undefined;
	readonly visibleRange?: TimeRange | undefined;
	readonly onVisibleRangeChange?: ((range: TimeRange) => void) | undefined;
};
export type ScopeOptions = { readonly ownTime: boolean; readonly ownView: boolean };
/** The robots the page can read, which widgets draw. Studio only reads them once something gets them. */
export type RobotSource = {
	readonly get: () => readonly RobotInfo[] | undefined;
	readonly subscribe: (listener: () => void) => () => void;
	readonly loadModel: (robot: string, part?: string) => Promise<RobotModel>;
};
const robotSource: RobotSource = {
	get: () => robots.get(),
	subscribe: (listener) => robots.subscribe(listener).unsubscribe,
	loadModel: loadRobotModel,
};
export type Mounted<Name extends keyof RendererProps> = {
	update: (props: RendererProps[Name]) => void;
	unmount: () => void;
};
/** One copy of the timeline and data, and what's drawn with it */
export type RendererScope = {
	mount: <Name extends keyof RendererProps>(
		element: HTMLElement,
		name: Name,
		props: RendererProps[Name],
	) => Mounted<Name>;
	setTimes: (times: LocalTimes) => void;
	dispose: () => void;
};
type Renderer = { createScope: (options: ScopeOptions & { robots: RobotSource }) => Promise<RendererScope> };
type RendererStart = { readonly manifest: unknown; readonly loader: string } | { readonly error: string };

async function open(): Promise<Renderer> {
	const port = openRendererPort();
	const start = await new Promise<RendererStart>((resolve, reject) => {
		const timeout = setTimeout(
			() => reject(new Error("Studio didn't send its widgets. Update Studio to use them.")),
			30000,
		);
		port.onmessage = ({ data }: MessageEvent<RendererStart>) => {
			clearTimeout(timeout);
			resolve(data);
		};
	});
	port.onmessage = null;
	if ('error' in start) throw new Error(start.error);
	const { manifest, loader } = start;
	const url = URL.createObjectURL(new Blob([loader], { type: 'text/javascript' }));
	const script = document.createElement('script');
	try {
		return await new Promise((resolve, reject) => {
			window.addEventListener(
				'doglog:renderer',
				(event) =>
					resolve((event as CustomEvent<(port: MessagePort, manifest: unknown) => Renderer>).detail(port, manifest)),
				{ once: true },
			);
			script.addEventListener('error', () => reject(new Error("This page can't run Studio's widgets.")));
			script.type = 'module';
			script.src = url;
			document.head.append(script);
		});
	} finally {
		script.remove();
		URL.revokeObjectURL(url);
	}
}

let renderer: Promise<Renderer> | undefined;
export async function createScope(options: ScopeOptions): Promise<RendererScope> {
	if (!renderer) {
		renderer = open();
		// Opened again by the next widget, ex. once the device is back online
		renderer.catch(() => {
			renderer = undefined;
		});
	}
	// The renderer outlives a scope that fails, and asks Studio again for the files it's missing
	return (await renderer).createScope({ ...options, robots: robotSource });
}

let shared: Promise<RendererScope> | undefined;
/** The copy of the timeline and data that follows Studio's, used by everything without its own time */
export function sharedScope(): Promise<RendererScope> {
	if (!shared) {
		shared = createScope({ ownTime: false, ownView: false });
		shared.catch(() => {
			shared = undefined;
		});
	}
	return shared;
}
