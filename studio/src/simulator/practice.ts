import type { MatchTimings } from '@/widgets/field/seasons/season';

export type PracticePhase = 'auto' | 'delay' | 'teleop' | 'done';

/** Where a practice match is `elapsed` seconds after Enable, and how many seconds its phase has left */
export function practiceAt(timings: MatchTimings, elapsed: number): { phase: PracticePhase; left: number } {
	let start = 0;
	for (const phase of ['auto', 'delay', 'teleop'] as const) {
		const end = start + timings[phase];
		if (elapsed < end) {
			return { phase, left: end - elapsed };
		}
		start = end;
	}
	return { phase: 'done', left: 0 };
}
