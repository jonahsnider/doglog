import { getStrokePoints } from 'perfect-freehand';
import type { PointerEvent } from 'react';
import type { FieldPoint, MeasureTool } from './geometry';

export type FieldTool = MeasureTool | 'pencil';
export type PencilPointAt = (event: Pick<PointerEvent, 'clientX' | 'clientY'>) => FieldPoint | undefined;

export function smoothStroke(samples: readonly FieldPoint[]) {
	return getStrokePoints(
		samples.map(({ x, y }) => [x, y]),
		{ size: 0, streamline: 0.65, last: true },
	).map(({ point: [x, y] }) => ({ x, y }));
}
