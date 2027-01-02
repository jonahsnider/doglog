// One copy of Studio's stores in an extension's frame, and the widgets and controls that read them
import { generateThemeCSS } from '@astryxdesign/core/theme';
import { QueryClientProvider } from '@tanstack/react-query';
import { createAtom } from '@tanstack/store';
import { useSelector } from '@tanstack/react-store';
import { StrictMode, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { OverlayRootContext } from '@/lib/overlay-root';
import { settingsStore, syncTheme } from '@/settings';
import { syncRobotParts } from '@/three/robot-parts-store';
import { studioTheme } from '@/theme/studio-astryx-theme';
import { queryClient } from '@/storage/listing';
import { StudioTheme } from '@/theme/studio-theme';
import { setHoverTime } from '@/timeline/hover';
import { mirrorTimeline } from '@/timeline/timeline';
import { resetView } from '@/widgets/graph/view';
import type { RendererUpdate, ScopeRequest } from '../protocol';
import { controls } from './controls';
import { mirrorExtensions } from './extensions';
import { createMirror } from './mirror';
import { mirrorRobots } from './robots';
import { createSync } from './sync';
import { WidgetHost } from './widget-host';
import type {
	RendererProps,
	RendererScope,
	RobotSource,
	ScopeOptions,
} from '../../../../../packages/extension-sdk/src/renderer';

type Mounted = {
	readonly id: string;
	readonly content: Element;
	readonly overlays: Element;
	readonly draw: () => React.ReactNode;
};

/** What a widget shows entries from, to tell when they change */
function shownEntries(props: object): string | undefined {
	return JSON.stringify('entries' in props ? props.entries : 'entry' in props ? props.entry : undefined);
}

/** An element of the shadow root that sizes like the element it's in, apart from the extension's own styles */
function shadowElement(root: ShadowRoot, styles: Partial<CSSStyleDeclaration>): HTMLElement {
	const element = document.createElement('div');
	Object.assign(element.style, styles);
	root.append(element);
	return element;
}

/** Torph adds its stylesheet to the document as its text first shows, where shadow roots don't get it */
function mirrorTextMorphStyles() {
	const sheet = new CSSStyleSheet();
	const update = () => {
		const text = [...document.head.querySelectorAll('style[data-torph]')].map((style) => style.textContent).join('');
		sheet.replaceSync(text);
	};
	const observer = new MutationObserver(update);
	observer.observe(document.head, { childList: true, subtree: true });
	update();
	return { sheet, stop: () => observer.disconnect() };
}

// A scope that's disposed leaves its modules for the next one, see `loader.js`, and widgets keep state by ID
let nextId = 0;
let themed = false;

export function createScope(
	port: MessagePort,
	styleSheet: CSSStyleSheet,
	{ ownTime, ownView, robots: robotSource }: ScopeOptions & { robots: RobotSource },
): RendererScope {
	const send = (request: ScopeRequest, transfer: Transferable[] = []) => port.postMessage(request, transfer);
	const mirror = createMirror(send);
	mirrorTimeline({ time: undefined, playback: 'paused', speed: 1, playbackRate: 1, live: false });
	const sync = createSync(send, ownTime, ownView);
	const robots = mirrorRobots(robotSource);
	const extensions = mirrorExtensions(send);
	syncRobotParts();
	const mountedStore = createAtom<readonly Mounted[]>([]);
	const { prose, component } = generateThemeCSS(studioTheme);
	const themeSheet = new CSSStyleSheet();
	themeSheet.replaceSync(`@layer reset{${prose}}@layer astryx-theme{${component}}`);

	const textMorph = mirrorTextMorphStyles();

	let root: ReturnType<typeof createRoot> | undefined;
	let release: number | undefined;

	function Root() {
		const mounted = useSelector(mountedStore);
		return (
			// The root theme styles the document too, so the extension's own Astryx components match Studio's
			<StudioTheme>
				<QueryClientProvider client={queryClient}>
					{mounted.map(({ id, content, overlays, draw }) =>
						createPortal(
							// Marks the theme inside the shadow root, where the document's marks don't reach
							<StudioTheme>
								<OverlayRootContext value={overlays}>{draw()}</OverlayRootContext>
							</StudioTheme>,
							content,
							id,
						),
					)}
				</QueryClientProvider>
			</StudioTheme>
		);
	}

	/** Stop receiving what widgets no longer show, unless another shows it soon */
	function scheduleRelease(): void {
		window.clearTimeout(release);
		release = window.setTimeout(mirror.releaseUnread, 5000);
	}

	port.addEventListener('message', ({ data }: MessageEvent<RendererUpdate>) => {
		const { settings, sources, times, histories, cursor, extensions: contributed } = data;
		if (contributed) {
			extensions.set(contributed);
		}
		if (settings) {
			settingsStore.set((current) => ({ ...current, ...settings }));
		}
		if (!root) {
			// Drawn once Studio's settings are here, so nothing flashes in the default theme
			if (!themed) {
				themed = true;
				syncTheme();
			}
			root = createRoot(document.createDocumentFragment());
			root.render(
				<StrictMode>
					<Root />
				</StrictMode>,
			);
		}
		sync.apply(() => {
			if (sources) {
				mirror.setSources(sources);
			}
			if (times) {
				mirror.setTimes(times);
			}
			if (histories) {
				mirror.setHistories(histories);
			}
		});
		sync.receive(cursor);
	});
	port.start();

	return {
		/** Draws a component in `element` until it's unmounted. Call `update` with its new props. */
		mount<Name extends keyof RendererProps>(element: HTMLElement, name: Name, initial: RendererProps[Name]) {
			// React runs effects twice in development, and an element keeps its shadow root
			const shadow = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
			shadow.adoptedStyleSheets = [styleSheet, themeSheet, textMorph.sheet];
			const inline = name !== 'widget';
			const content = shadowElement(shadow, inline ? { display: 'contents' } : { height: '100%' });
			const overlays = shadowElement(shadow, { display: 'contents' });
			overlays.dataset['astryxTheme'] = studioTheme.name;
			const id = `widget-${nextId++}`;
			const set = (props: RendererProps[Name]) => {
				const draw = () => {
					if (name === 'widget') {
						// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The props are for `name`
						return <WidgetHost id={id} {...(props as RendererProps['widget'])} />;
					}
					// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The props are for `name`
					const Control = controls[name] as React.ComponentType<RendererProps[Name]>;
					return (
						<Suspense>
							<Control {...props} />
						</Suspense>
					);
				};
				const mounted: Mounted = { id, content, overlays, draw };
				mountedStore.set((all) =>
					all.some((other) => other.id === id)
						? all.map((other) => (other.id === id ? mounted : other))
						: [...all, mounted],
				);
			};
			set(initial);
			let shown = shownEntries(initial);
			return {
				update(props: RendererProps[Name]): void {
					set(props);
					const next = shownEntries(props);
					if (next !== shown) {
						shown = next;
						scheduleRelease();
					}
				},
				unmount(): void {
					mountedStore.set((all) => all.filter((other) => other.id !== id));
					scheduleRelease();
					// After React removes what it drew in them
					window.setTimeout(() => {
						content.remove();
						overlays.remove();
					});
				},
			};
		},
		setTimes: (times) => sync.setLocal(times),
		dispose(): void {
			textMorph.stop();
			window.clearTimeout(release);
			sync.dispose();
			root?.unmount();
			robots.dispose();
			extensions.dispose();
			// Empties the stores for the next scope
			mirror.setSources([]);
			resetView();
			setHoverTime(undefined);
			send({ type: 'close' });
			port.close();
		},
	};
}
