import { expect, test } from 'vite-plus/test';
import { practiceAt } from '@/simulator/practice';

const timings = { auto: 20, delay: 3, teleop: 140 };

test('phases follow each other, each counting down its own time', () => {
	expect(practiceAt(timings, 0)).toEqual({ phase: 'auto', left: 20 });
	expect(practiceAt(timings, 19.5)).toEqual({ phase: 'auto', left: 0.5 });
	expect(practiceAt(timings, 20)).toEqual({ phase: 'delay', left: 3 });
	expect(practiceAt(timings, 23)).toEqual({ phase: 'teleop', left: 140 });
	expect(practiceAt(timings, 162.5)).toEqual({ phase: 'teleop', left: 0.5 });
	expect(practiceAt(timings, 163)).toEqual({ phase: 'done', left: 0 });
});

test('a phase of 0 s is skipped', () => {
	expect(practiceAt({ auto: 15, delay: 0, teleop: 135 }, 15)).toEqual({ phase: 'teleop', left: 135 });
});
