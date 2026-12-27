import * as z from 'zod';
import { readStorage, writeStorage } from '@/lib/persisted-store';

const point = z.object({ x: z.number(), y: z.number() });
const vector = point.extend({ z: z.number() });
const savedView = z.object({
	shared: z
		.object({
			from: z.enum(['2d', '3d']),
			view: z.object({ center: point, metersPerPixel: z.number().positive() }).optional(),
		})
		.optional(),
	camera: z
		.object({
			azimuth: z.number(),
			size: z.object({ width: z.number().positive(), height: z.number().positive() }),
			orbit: z.object({ target: vector, azimuth: z.number(), elevation: z.number(), distance: z.number().positive() }),
			robot: vector.optional(),
			robotHeading: z.number().optional(),
		})
		.optional(),
	follow: z
		.object({
			id: z.string(),
			rotation: z.boolean().optional(),
			from: z.object({ alliance: z.enum(['red', 'blue']), number: z.literal([1, 2, 3]) }).optional(),
		})
		.optional(),
});

type SavedView = z.infer<typeof savedView>;
const views = new Map<string, SavedView>();
const pending = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;

export function fieldView(paneId: string): SavedView {
	let view = views.get(paneId);
	if (!view) {
		view = savedView.safeParse(readStorage(`field-view:${paneId}`)).data ?? {};
		views.set(paneId, view);
	}
	return view;
}

// Playback can move the camera every frame. Keep the latest view in memory and batch disk writes.
function flush() {
	clearTimeout(timer);
	timer = undefined;
	for (const id of pending) {
		writeStorage(`field-view:${id}`, views.get(id));
	}
	pending.clear();
}

if (typeof window !== 'undefined') {
	window.addEventListener('pagehide', flush);
}

export function saveFieldView(paneId: string, change: Partial<SavedView>) {
	Object.assign(fieldView(paneId), change);
	pending.add(paneId);
	timer ??= setTimeout(flush, 500);
}
