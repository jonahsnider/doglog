// Extensions count seconds from the start of the timeline, and samples use microseconds on their own clock
import { getTimeRange } from '@/data/data-store';

export const micros = 1_000_000;

export function timestamp(offset: number): number {
	return (getTimeRange()?.start ?? 0) + Math.round(offset * micros);
}

export function seconds(time: number): number {
	return (time - (getTimeRange()?.start ?? 0)) / micros;
}
