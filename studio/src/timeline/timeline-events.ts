import type { AnnotationSpan } from '@/timeline/annotations';
import { alertFills } from '@/timeline/colors';
import type { AlertSpan } from '@/timeline/events';
import type { TimeScale } from '@/timeline/scale';

/** Anything marked above the timeline's track */
export type TimelineEvent = AlertSpan | AnnotationSpan;

export function isAlert(event: TimelineEvent): event is AlertSpan {
	return 'level' in event;
}

export function eventKey(event: TimelineEvent): string | number {
	return isAlert(event) ? `${event.start}:${event.level}:${event.text}` : event.id;
}

export function eventColor(event: TimelineEvent): string {
	return isAlert(event) ? alertFills[event.level] : (event.color ?? 'var(--color-accent)');
}

/** The events within `slop` of a position along the track, both in % of its width */
export function eventsNear<T extends TimelineEvent>(
	events: readonly T[],
	{ toPercent, toTime }: TimeScale,
	percent: number,
	slop: number,
): T[] {
	if (events.length === 0) {
		return [];
	}
	// Convert the edges once instead of every event, since converting searches the compressed spans
	const from = toTime(percent - slop);
	const to = toTime(percent + slop);
	// Without a duration, every position has the same time but events are only drawn in one place
	if (from === to && Math.abs(toPercent(from) - percent) > slop) {
		return [];
	}
	return events.filter((event) => event.start <= to && event.end >= from);
}
