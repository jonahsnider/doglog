import { expect, test } from 'vite-plus/test';
import type { AnnotationSpan } from './annotations';
import type { AlertSpan } from './events';
import { createTimeScale } from './scale';
import { eventsNear } from './timeline-events';

test('alerts and annotations are found by their distance on the track, even beside compressed time', () => {
	// 100 µs of normal time, 800 µs compressed, 100 µs of normal time
	const scale = createTimeScale(0, 1000, [{ start: 100, end: 900 }]);
	const alert: AlertSpan = { start: 0, end: 100, level: 'error', text: 'Brownout' };
	const point: AnnotationSpan = { id: 0, start: 900, end: 900, label: 'Shot', source: undefined };
	const near = (time: number, slop: number) => eventsNear([alert, point], scale, scale.toPercent(time), slop);
	expect(near(50, 1)).toEqual([alert]);
	expect(near(500, 1)).toEqual([]);
	expect(near(500, 2)).toEqual([alert, point]);
	expect(near(901, 1)).toEqual([point]);
});

test('without a duration, events are only found where they are drawn', () => {
	const scale = createTimeScale(1000, 0, []);
	const point: AnnotationSpan = { id: 0, start: 1000, end: 1000, label: 'Shot', source: undefined };
	expect(eventsNear([point], scale, scale.toPercent(1000), 1)).toEqual([point]);
	expect(eventsNear([point], scale, 50, 1)).toEqual([]);
});
