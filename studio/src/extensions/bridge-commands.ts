import { fieldShape, type createFieldOverlays } from './field-overlays';
import { setDashboardVariable } from '@/dashboards/variables';
import { extensionOptions } from './options';
import * as z from 'zod';
import { timelineAnnotation, type createAnnotations } from '@/timeline/annotations';
import { getSources, sourceData, sourceId, visibleSources } from '@/data/source-store';
import { getTimeRange } from '@/data/data-store';
import { setHoverTime } from '@/timeline/hover';
import { getTimeline, goLive, seek, setSpeed, stopFollowing, togglePlayback } from '@/timeline/timeline';
import { panTime, resetView } from '@/widgets/graph/view';
import type { WidgetProps } from '@/widgets/widget-type';
import type { Command } from '../../../packages/extension-sdk/src/protocol';
import type { ExtensionWidget } from './manifest';
import { micros, type subscriptions } from './bridge-data';

const time = z
	.number()
	.min(-Number.MAX_SAFE_INTEGER / micros)
	.max(Number.MAX_SAFE_INTEGER / micros);
const commands = z.discriminatedUnion('type', [
	z.object({ type: z.literal('variable'), name: z.string().min(1), json: z.string().optional(), persist: z.boolean() }),
	z.object({ type: z.literal('fieldOverlay'), name: z.string().trim().min(1), shapes: z.array(fieldShape) }),
	z.object({ type: z.literal('watch'), id: z.string(), channel: z.enum(['value', 'samples']), active: z.boolean() }),
	z.object({
		type: z.literal('annotations'),
		source: z.string(),
		group: z.string().trim().min(1),
		items: z.array(timelineAnnotation),
	}),
	z.object({ type: z.literal('seek'), time }),
	z.object({ type: z.literal('hover'), time: time.optional() }),
	z.object({ type: z.literal('view'), range: z.object({ start: time, end: time }).optional() }),
	z.object({ type: z.enum(['play', 'pause', 'follow']) }),
	z.object({ type: z.literal('speed'), speed: z.number().positive() }),
	z.object({
		type: z.literal('option'),
		id: z.string(),
		value: z.union([z.string(), z.number(), z.boolean()]).optional(),
	}),
	z.object({ type: z.literal('state'), json: z.string() }),
]) satisfies z.ZodType<Command>;

export function handleCommand(
	message: unknown,
	props: WidgetProps | undefined,
	widget: ExtensionWidget | undefined,
	data: ReturnType<typeof subscriptions>,
	annotations: ReturnType<typeof createAnnotations>,
	overlays: ReturnType<typeof createFieldOverlays>,
	dashboardId?: string,
) {
	const parsed = commands.safeParse(message);
	if (!parsed.success) {
		return;
	}
	const command = parsed.data;
	const origin = getTimeRange()?.start ?? 0;
	const timestamp = (seconds: number) => origin + Math.round(seconds * micros);
	const { playback, live } = getTimeline();
	switch (command.type) {
		case 'variable':
			if (dashboardId !== undefined) {
				setDashboardVariable(dashboardId, command.name, command.json, command.persist);
			}
			break;
		case 'fieldOverlay':
			overlays.set(command.name, command.shapes);
			break;
		case 'annotations': {
			const source = visibleSources(getSources()).find((item) => sourceId(item) === command.source);
			const target = source && sourceData(source);
			if (target) {
				annotations.set(target, command.group, command.items, origin);
			}
			break;
		}
		case 'watch':
			data.watch(command.id, command.channel, command.active);
			break;
		case 'seek':
			seek(timestamp(command.time));
			break;
		case 'hover':
			setHoverTime(command.time === undefined ? undefined : timestamp(command.time));
			break;
		case 'view': {
			const { range } = command;
			if (!range) {
				resetView();
			} else if (range.end > range.start) {
				stopFollowing();
				panTime({ start: timestamp(range.start), end: timestamp(range.end) }, 0);
			}
			break;
		}
		case 'play':
			if (playback !== 'playing') {
				stopFollowing();
				togglePlayback();
			}
			break;
		case 'pause':
			if (playback !== 'paused') {
				togglePlayback();
			}
			break;
		case 'follow':
			if (live) {
				goLive();
			}
			break;
		case 'speed':
			setSpeed(command.speed);
			break;
		case 'state': {
			try {
				JSON.parse(command.json);
			} catch {
				return;
			}
			props?.setOption('extensionState', command.json);
			break;
		}
		case 'option': {
			if (!props || !widget) {
				return;
			}
			const { id, value } = command;
			const options = extensionOptions(widget);
			if (!Object.hasOwn(options, id)) {
				return;
			}
			const encoded = value === undefined ? undefined : z.safeEncode(options[id]!.schema, value);
			if (encoded && !encoded.success) {
				return;
			}
			props.setOption(id, encoded?.data);
			break;
		}
	}
}
