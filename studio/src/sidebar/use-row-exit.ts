import { type Transition, usePresenceData } from 'motion/react';
import { duration, easing, useReducesMotion } from '@/lib/motion';

export function useRowExit(
	id: string,
	rowIndex: number | undefined,
	present: boolean,
	isDragSource: boolean,
	transition: Transition,
) {
	const starts: unknown = usePresenceData();
	const reduced = useReducesMotion();
	// Dragged rows have already left their spot in the list.
	if (isDragSource || reduced) {
		return { opacity: 0, transition: { duration: 0 } };
	}
	const start: unknown = starts instanceof Map ? starts.get(id) : undefined;
	if (present || typeof start !== 'number' || rowIndex === undefined) {
		return { opacity: 0, transition };
	}
	return {
		folding: rowIndex - start,
		opacity: 1,
		transition: { duration: duration.fastMax, ease: easing.exit },
	};
}
