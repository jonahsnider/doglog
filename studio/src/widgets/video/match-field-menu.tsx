import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { IconButton } from '@astryxdesign/core/IconButton';
import { colorVars, radiusVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import ScanQrCodeIcon from 'lucide-react/icons/scan-qr-code';
import { AnimatePresence } from 'motion/react';
import { type RefObject, use, useEffect, useRef, useState } from 'react';
import { toastManager } from '@/components/toast';
import { useDataSnapshot } from '@/data/data-store';
import { getDashboard } from '@/dashboards/dashboards';
import { showLockedToast } from '@/dashboards/lock-ui';
import { focusPane, zoomPane } from '@/dashboards/pane-state';
import { DashboardIdContext, DashboardLayoutContext, getZoomedPane, updateLayout } from '@/dashboards/panes';
import { useEditableDashboards } from '@/embed/options';
import { useMediaQuery } from '@/hooks/use-media-query';
import { isMobileLayout } from '@/lib/mobile-layout';
import { findPane, panes, type Widget } from '@doglog/dashboards/panes/layout';
import { useWidgetMenu } from '@/panes/widget-menu';
import { isField3d, setCameraMatch, useShownFieldViews } from '@/widgets/field/camera-match';
import { fieldOptions } from '@/widgets/field/options';
import { seasonModelUrl } from '@/widgets/field/season-files';
import { fieldSeason } from '@/widgets/field/seasons';
import { optionValues, setWidgetOption } from '@doglog/dashboards/widgets/options';
import { CameraMatchCrop, type FrameCrop } from '@/widgets/video/camera-match-crop';
import type { CameraMatchRequest, CameraMatchResult } from '@/widgets/video/camera-match-worker';
import type { Player } from '@/widgets/video/player';

const matchLabel = 'Match field view to this frame';

const styles = stylex.create({
	button: {
		position: 'absolute',
		insetBlockEnd: spacingVars['--spacing-2'],
		insetInlineEnd: spacingVars['--spacing-2'],
		// The button is translucent, so it's hard to see over a dark video in the light theme
		backgroundColor: colorVars['--color-background-popover'],
		borderRadius: radiusVars['--radius-element'],
	},
});

const failureMessages = {
	tags: (field: string) => `Pause on a frame with at least two clear AprilTags from the ${field} field.`,
	field: (field: string) => `The ${field} field has no 3D model with AprilTags.`,
	pose: () => 'Try a frame with tags on different surfaces or farther apart.',
	analysis: () => 'The frame could not be analyzed. Try again.',
};

/** A field widget's season, which isn't inferred from bindings */
const widgetSeason = (widget: Widget | undefined) =>
	fieldSeason(optionValues({ options: fieldOptions }, widget, [])['season']);

function findField(dashboardId: string, fieldId: string) {
	const layout = getDashboard(dashboardId)?.layout;
	const pane = layout && findPane(layout, fieldId);
	return pane?.widget?.type === 'field' ? pane : undefined;
}

/** Say the match worked when the field is off screen: phones show one pane at a time, and zooming a pane hides the rest */
function showMatched(dashboardId: string, fieldId: string) {
	const dashboard = getDashboard(dashboardId);
	const zoomed = dashboard && getZoomedPane(dashboard);
	if (!isMobileLayout() && (zoomed === undefined || zoomed.id === fieldId)) {
		return;
	}
	toastManager.add({
		type: 'success',
		title: 'Matched field view',
		// The mobile apps choose which pane is shown or zoomed themselves
		actionProps:
			import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1'
				? undefined
				: {
						children: 'Show field',
						onClick: () => {
							zoomPane(dashboardId, undefined);
							focusPane(dashboardId, fieldId);
						},
					},
	});
}

/** Match a single frame on demand. Scrubbing and playback never run the detector. */
export function MatchFieldMenu({ player }: { player: RefObject<Player | null> }) {
	const layout = use(DashboardLayoutContext);
	const dashboardId = use(DashboardIdContext);
	const cancel = useRef<() => void>(undefined);
	const [selection, setSelection] = useState<{ fieldId: string; frame: HTMLCanvasElement }>();
	useEffect(() => () => cancel.current?.(), []);

	const match = (fieldId: string, frame: HTMLCanvasElement, crop?: FrameCrop) => {
		try {
			// The crop is treated as a separate camera image, including its center and aspect ratio.
			const { x, y, width, height } = crop ?? { x: 0, y: 0, width: frame.width, height: frame.height };
			const image = frame.getContext('2d')!.getImageData(x, y, width, height);
			const season = widgetSeason(findPane(layout, fieldId)?.widget);
			const worker = new Worker(new URL('./camera-match-worker.ts', import.meta.url), { type: 'module' });
			const toast = toastManager.add({ type: 'loading', title: 'Matching field view…' });
			const stop = () => {
				worker.removeEventListener('message', onMessage);
				worker.removeEventListener('error', onError);
				worker.terminate();
				toastManager.close(toast);
				cancel.current = undefined;
			};
			cancel.current = stop;
			const finish = (result: CameraMatchResult | { failure: 'field' }) => {
				if (cancel.current !== stop) {
					return;
				}
				stop();
				if ('failure' in result) {
					toastManager.add({
						type: 'error',
						title: 'Couldn’t match the field view',
						description: failureMessages[result.failure](season?.name ?? 'selected'),
					});
					return;
				}
				const field = findField(dashboardId, fieldId);
				if (field && !isField3d(field)) {
					updateLayout(dashboardId, (current) => setWidgetOption(current, fieldId, 'view', '3d'));
				}
				// The field stays in 2D if the dashboard was locked while matching
				const updated = findField(dashboardId, fieldId);
				if (updated && isField3d(updated)) {
					setCameraMatch(fieldId, result.match);
					showMatched(dashboardId, fieldId);
				}
			};
			const onMessage = (event: MessageEvent<CameraMatchResult>) => finish(event.data);
			const onError = () => finish({ failure: 'analysis' });
			worker.addEventListener('message', onMessage);
			worker.addEventListener('error', onError);
			if (season?.model === undefined) {
				finish({ failure: 'field' });
				return;
			}
			seasonModelUrl(season)
				.then((model) => {
					if (model === undefined) {
						throw new Error(`The ${season.name} field has no model`);
					}
					worker.postMessage({ image, model } satisfies CameraMatchRequest, [image.data.buffer]);
					return undefined;
				})
				.catch(() => finish({ failure: 'analysis' }));
		} catch (error) {
			cancel.current?.();
			toastManager.add({
				type: 'error',
				title: 'Couldn’t read the video frame',
				description:
					error instanceof DOMException && error.name === 'SecurityError'
						? 'Check your team’s storage in Cloud. Its CORS rule has to let Studio read videos.'
						: undefined,
			});
		}
	};

	const capture = (fieldId: string, cropped: boolean) => {
		if (cancel.current) {
			return;
		}
		// Matching shows the field in 3D, which would edit the dashboard
		const field = findField(dashboardId, fieldId);
		if (getDashboard(dashboardId)?.locked === true && field && !isField3d(field)) {
			showLockedToast(dashboardId);
			return;
		}
		try {
			const frame = player.current?.captureFrame?.();
			if (!frame) {
				toastManager.add({
					type: 'warning',
					title: 'No video frame yet',
					description: 'Wait for the video to load, or play it briefly, then try again.',
				});
			} else if (cropped) {
				setSelection({ fieldId, frame });
			} else {
				match(fieldId, frame);
			}
		} catch {
			toastManager.add({ type: 'error', title: 'Couldn’t read the video frame' });
		}
	};

	const editable = useEditableDashboards();
	const views = useShownFieldViews();
	// A field's season can come from the open log
	const fields = useDataSnapshot(() =>
		panes(layout)
			.filter(
				(pane) =>
					pane.widget?.type === 'field' &&
					// The 2023 field's tag16h5 tags can't be detected
					widgetSeason(pane.widget)?.aprilTags?.name === 'tag36h11' &&
					(editable || isField3d(pane, views)),
			)
			.map(({ id }) => ({ id })),
	);
	const [only, other] = fields;
	useWidgetMenu(() => {
		const disabled = cancel.current !== undefined;
		if (!only) {
			return {};
		}
		const item = (label: string, cropped: boolean) =>
			other
				? {
						label,
						items: fields.map(({ id }, index) => ({
							label: `Field ${index + 1}`,
							onSelect: () => capture(id, cropped),
						})),
					}
				: { label, onSelect: () => capture(only.id, cropped) };
		return {
			actions: [
				{
					label: matchLabel,
					disabled,
					items: [item('Use full frame', false), item('Crop frame…', true)],
				},
			],
		};
	});

	const touch = useMediaQuery('(pointer: coarse)');
	const button = {
		label: matchLabel,
		tooltip: matchLabel,
		icon: <ScanQrCodeIcon />,
		size: touch ? 'lg' : 'sm',
	} as const;
	const container = stylex.props(styles.button);
	return (
		<>
			{only && (
				<div {...container} className={`${container.className} capture-hidden`}>
					{other ? (
						<DropdownMenu
							placement="above"
							alignment="end"
							button={{ ...button, isIconOnly: true }}
							items={fields.map(({ id }, index) => ({
								label: `Field ${index + 1}`,
								onClick: () => capture(id, false),
							}))}
						/>
					) : (
						<IconButton {...button} onClick={() => capture(only.id, false)} />
					)}
				</div>
			)}
			<AnimatePresence>
				{selection && (
					<CameraMatchCrop
						frame={selection.frame}
						onClose={() => setSelection(undefined)}
						onMatch={(crop) => {
							setSelection(undefined);
							match(selection.fieldId, selection.frame, crop);
						}}
					/>
				)}
			</AnimatePresence>
		</>
	);
}
