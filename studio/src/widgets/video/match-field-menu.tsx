import { AnimatePresence } from 'motion/react';
import { type RefObject, use, useEffect, useRef, useState } from 'react';
import { toastManager } from '@/components/toast';
import { getDashboard } from '@/dashboards/dashboards';
import { DashboardIdContext, DashboardLayoutContext, updateLayout } from '@/dashboards/panes';
import { findPane, panes } from '@doglog/dashboards/panes/layout';
import { useWidgetMenu } from '@/panes/widget-menu';
import { setCameraMatch } from '@/widgets/field/camera-match';
import { fieldOptions } from '@/widgets/field/options';
import { seasonModelUrl } from '@/widgets/field/season-files';
import { fieldSeason } from '@/widgets/field/seasons';
import { optionValues, pickedOption, setWidgetOption } from '@doglog/dashboards/widgets/options';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';
import { CameraMatchCrop, type FrameCrop } from '@/widgets/video/camera-match-crop';
import type { CameraMatchRequest, CameraMatchResult } from '@/widgets/video/camera-match-worker';
import type { Player } from '@/widgets/video/player';

const failureMessages = {
	tags: (field: string) => `Pause on a frame with at least two clear AprilTags from the ${field} field.`,
	field: (field: string) => `The ${field} field has no 3D model with AprilTags.`,
	pose: () => 'Try a frame with tags on different surfaces or farther apart.',
	analysis: () => 'The frame could not be analyzed. Try again with a local video file.',
};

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
			// The field widget's season, which isn't inferred from bindings
			const season = fieldSeason(
				optionValues({ options: fieldOptions }, findPane(layout, fieldId)?.widget, [])['season'],
			);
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
				const currentLayout = getDashboard(dashboardId)?.layout;
				const widget = currentLayout && findPane(currentLayout, fieldId)?.widget;
				if (widget?.type === 'field') {
					if (pickedOption(widget, widgetOptions.field.view) !== '3d') {
						updateLayout(dashboardId, (current) => setWidgetOption(current, fieldId, 'view', '3d'));
					}
					setCameraMatch(fieldId, result.match);
				}
			};
			const onMessage = (event: MessageEvent<CameraMatchResult>) => finish(event.data);
			const onError = () => finish({ failure: 'analysis' });
			worker.addEventListener('message', onMessage);
			worker.addEventListener('error', onError);
			const aprilTags = season?.aprilTags;
			if (!aprilTags || season.model === undefined) {
				finish({ failure: 'field' });
				return;
			}
			seasonModelUrl(season)
				.then((model) => {
					if (model === undefined) {
						throw new Error(`The ${season.name} field has no model`);
					}
					worker.postMessage({ image, model, aprilTags: aprilTags.name } satisfies CameraMatchRequest, [
						image.data.buffer,
					]);
					return undefined;
				})
				.catch(() => finish({ failure: 'analysis' }));
		} catch {
			cancel.current?.();
			toastManager.add({ type: 'error', title: 'Couldn’t read the video frame' });
		}
	};

	const capture = (fieldId: string, cropped: boolean) => {
		if (cancel.current) {
			return;
		}
		try {
			const frame = player.current?.captureFrame?.();
			if (!frame) {
				toastManager.add({
					type: 'warning',
					title: 'No video frame yet',
					description: 'Wait for the video to load and try again.',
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

	useWidgetMenu(() => {
		const fields = panes(layout).filter(({ widget }) => widget?.type === 'field');
		const disabled = cancel.current !== undefined;
		const [only, other] = fields;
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
					label: 'Match field view to this frame',
					disabled,
					items: [item('Use full frame', false), item('Crop frame…', true)],
				},
			],
		};
	});

	return (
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
	);
}
