import * as z from 'zod';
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
	z.object({ type: z.literal('watch'), id: z.string(), channel: z.enum(['value', 'samples']), active: z.boolean() }),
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
	props: WidgetProps,
	widget: ExtensionWidget,
	data: ReturnType<typeof subscriptions>,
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
			props.setOption('extensionState', command.json);
			break;
		}
		case 'option': {
			const { id, value } = command;
			if (!widget.options || !Object.hasOwn(widget.options, id)) {
				return;
			}
			const option = widget.options[id]!;
			if (value !== undefined) {
				if (option.type === 'number') {
					if (typeof value !== 'number' || value < (option.min ?? -Infinity) || value > (option.max ?? Infinity)) {
						return;
					}
				} else if (option.type === 'boolean') {
					if (typeof value !== 'boolean') {
						return;
					}
				} else if (
					typeof value !== 'string' ||
					(option.type === 'select' && !option.choices?.includes(value)) ||
					(option.type === 'color' && !/^#[\da-f]{6}$/iu.test(value))
				) {
					return;
				}
			}
			props.setOption(id, value === undefined ? undefined : String(value));
			break;
		}
	}
}
