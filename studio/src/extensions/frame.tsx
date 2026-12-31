import { Button } from '@astryxdesign/core/Button';
import * as stylex from '@stylexjs/stylex';
import { mountDesktopSite } from './desktop-site';
import { Icon } from '@astryxdesign/core/Icon';
import BlocksIcon from 'lucide-react/icons/blocks';
import { DashboardIdContext } from '@/dashboards/panes';
import { use, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { WidgetProps } from '@/widgets/widget-type';
import { WidgetEmpty } from '@/widgets/widget-empty';
import { connectBridge } from './bridge';
import { reportDiagnostic } from './diagnostics';
import { PlacementContext } from './placement';
import { extensionFiles, type Extension } from './manager';
import type { ExtensionWidget } from './manifest';
import type { Placement } from '../../../packages/extension-sdk/src/protocol';

const styles = stylex.create({ frame: { display: 'block', width: '100%', height: '100%', borderWidth: 0 } });

type Props = WidgetProps & { placement: Placement; extension: Extension; widget: ExtensionWidget };

async function mount(frame: HTMLIFrameElement, extension: Extension, widget: ExtensionWidget, signal: AbortSignal) {
	if (extension.url !== undefined) {
		frame.src = new URL(widget.entry, extension.baseUrl).href;
		return;
	}
	const files = extensionFiles(extension.key);
	if (STUDIO_DESKTOP) {
		const url = await mountDesktopSite(files, signal);
		if (signal.aborted) {
			return;
		}
		frame.src = new URL(widget.entry, url).href;
	} else {
		const { mountWebSite } = await import('./web-site');
		if (!signal.aborted) {
			signal.addEventListener('abort', mountWebSite(frame, files, widget.entry), { once: true });
		}
	}
}

function startFrame(
	dashboardId: string | undefined,
	frame: HTMLIFrameElement,
	getProps: () => Props,
	bridge: { current: ReturnType<typeof connectBridge> | undefined },
	setFailure: (message: string) => void,
) {
	const { extension, widget, paneId } = getProps();
	const controller = new AbortController();
	let port: MessagePort | undefined;
	let retry: number | undefined;
	let timeout: number | undefined;
	function stop() {
		window.clearInterval(retry);
		window.clearTimeout(timeout);
		bridge.current?.dispose();
		bridge.current = undefined;
		port?.close();
		port = undefined;
	}
	function fail(message: string) {
		if (controller.signal.aborted) {
			return;
		}
		stop();
		reportDiagnostic(extension.key, paneId, 'fatal', message);
		setFailure(message);
	}
	function offer() {
		if (!frame.contentWindow) {
			return;
		}
		port?.close();
		const { port1, port2 } = new MessageChannel();
		port = port1;
		port1.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
			if (port !== port1 || data === null || typeof data !== 'object' || !('type' in data)) {
				return;
			}
			if (data.type === 'ready' && !bridge.current) {
				if (!('protocol' in data) || data.protocol !== 1) {
					fail('This widget uses an incompatible SDK. Check the extension and Studio versions.');
					return;
				}

				window.clearInterval(retry);
				window.clearTimeout(timeout);
				bridge.current = connectBridge(port1, extension, () => dashboardId, { getProps, element: frame, widget });
			} else if (
				data.type === 'diagnostic' &&
				'level' in data &&
				'message' in data &&
				typeof data.message === 'string'
			) {
				if (data.level === 'fatal') {
					fail(data.message.slice(0, 512));
				} else if (data.level === 'error' || data.level === 'warn') {
					reportDiagnostic(extension.key, paneId, data.level, data.message);
				}
			}
		});
		port1.start();
		// A sandboxed document has an opaque origin. Send only a fresh port to this window.
		frame.contentWindow.postMessage({ type: 'doglog:connect' }, '*', [port2]);
	}
	function loaded() {
		stop();
		frame.dataset['capturePending'] = '';
		timeout = window.setTimeout(
			() => fail('The widget did not connect. Check that it loads the Studio extension SDK.'),
			15000,
		);
		retry = window.setInterval(offer, 300);
		offer();
	}
	frame.addEventListener('load', loaded);
	timeout = window.setTimeout(
		() => fail('The widget did not load. Check the extension or its development server.'),
		20000,
	);
	void mount(frame, extension, widget, controller.signal).catch((error: unknown) => fail(String(error)));
	return () => {
		frame.removeEventListener('load', loaded);
		controller.abort();
		stop();
	};
}
export function ExtensionFrame(widgetProps: Omit<Props, 'placement'>) {
	const { name: pageName, ...placement } = use(PlacementContext);
	const contextId = use(DashboardIdContext);
	const dashboardId = placement.type === 'page' ? undefined : contextId;
	const props: Props = { ...widgetProps, placement };
	const name = pageName ?? props.widget.name;
	const current = useRef(props);
	const bridge = useRef<ReturnType<typeof connectBridge> | undefined>(undefined);
	const ref = useRef<HTMLIFrameElement>(null);
	const [failure, setFailure] = useState<string>();
	useLayoutEffect(() => {
		current.current = props;
		bridge.current?.refresh();
	});
	useEffect(() => {
		const frame = ref.current;
		if (!frame || failure !== undefined) {
			return undefined;
		}
		return startFrame(dashboardId, frame, () => current.current, bridge, setFailure);
	}, [dashboardId, failure]);
	if (failure !== undefined) {
		return (
			<WidgetEmpty icon={<Icon icon={BlocksIcon} />} title={`Could not run ${name}`} description={failure}>
				<Button
					label={placement.type === 'page' ? 'Reload page' : 'Reload widget'}
					onClick={() => setFailure(undefined)}
				/>
			</WidgetEmpty>
		);
	}
	return (
		<iframe
			{...stylex.props(styles.frame)}
			title={name}
			data-capture-pending=""
			sandbox="allow-scripts"
			referrerPolicy="no-referrer"
			ref={ref}
		/>
	);
}
