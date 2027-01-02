import { createAtom } from '@tanstack/store';
import * as z from 'zod';
import type { DataSet } from '@/data/data-set';
import type { FieldShape, FieldEvent } from '../../../packages/extension-sdk/src/protocol';
import { assetPath, optionColor } from './manifest';
import type { Extension } from './manager';

const point = z.object({ x: z.number(), y: z.number(), z: z.number().optional() });
const style = {
	id: z.string().min(1).optional(),
	draggable: z.boolean().optional(),
	description: z.string().optional(),
	color: optionColor.optional(),
	opacity: z.number().min(0).max(1).optional(),
	seekTime: z
		.number()
		.min(0)
		.max(Number.MAX_SAFE_INTEGER / 1e6)
		.optional(),
};
export const fieldShape = z.discriminatedUnion('type', [
	z.object({ ...style, type: z.enum(['point', 'circle']), center: point, radius: z.number().positive().optional() }),
	z.object({ ...style, type: z.enum(['line', 'arrow']), from: point, to: point }),
	z.object({ ...style, type: z.literal('path'), points: z.array(point).min(2) }),
	z.object({ ...style, type: z.literal('polygon'), points: z.array(point).min(3) }),
	z.object({ ...style, type: z.literal('text'), position: point, text: z.string().min(1) }),
	z.object({
		...style,
		type: z.literal('model'),
		position: point,
		path: assetPath.regex(/\.glb$/iu),
		scale: z.number().positive().optional(),
		yaw: z.number().optional(),
		pitch: z.number().optional(),
		roll: z.number().optional(),
	}),
]) satisfies z.ZodType<FieldShape>;

export function fieldOverlayKey(extensionId: string, name: string) {
	return `${extensionId}:${name}`;
}
type Frame = { time: number; shapes: readonly FieldShape[] };
type Content =
	| { data: DataSet; origin: number; frames: readonly Frame[] }
	| { data: undefined; shapes: readonly FieldShape[]; send: (event: FieldEvent) => void };

export type Overlay = {
	owner: number;
	extensionId: string;
	key: string;
	name: string;
} & Content;
export const fieldOverlays = createAtom<readonly Overlay[]>([]);
export const activeFieldOverlays = createAtom<ReadonlyMap<string, number>>(new Map());
let nextOwner = 0;
function createOwner(extensionId: string) {
	const owner = ++nextOwner;
	return {
		set(name: string, value: Content) {
			const key = fieldOverlayKey(extensionId, name);
			fieldOverlays.set((all) => {
				const index = all.findIndex((item) => item.owner === owner && item.key === key);
				const group = { owner, extensionId, key, name, ...value };
				return index < 0 ? [...all, group] : all.with(index, group);
			});
		},
		dispose: () => {
			fieldOverlays.set((all) => all.filter((item) => item.owner !== owner));
		},
	};
}
export function createProcessorOverlays(extension: Extension) {
	const owner = createOwner(extension.manifest.id);
	return {
		set(data: DataSet, name: string, frames: readonly Frame[], origin: number) {
			owner.set(name, { data, frames, origin: origin - data.offset });
		},
		dispose: owner.dispose,
	};
}
export function createFieldOverlays(extensionId: string, send: (event: FieldEvent) => void) {
	const owner = createOwner(extensionId);
	return {
		set(name: string, shapes: readonly FieldShape[]) {
			owner.set(name, { data: undefined, shapes, send });
		},
		dispose: owner.dispose,
	};
}

export function frameAt(frames: readonly Frame[], time: number) {
	let low = 0;
	let high = frames.length;
	while (low < high) {
		const mid = Math.floor((low + high) / 2);
		if (frames[mid]!.time <= time) {
			low = mid + 1;
		} else {
			high = mid;
		}
	}
	return frames[low - 1]?.shapes ?? [];
}
