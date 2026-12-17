import { packNumbers } from '@/data/vendor-log-reader';
import { expect, test } from 'vite-plus/test';
import { createSamples, type Samples } from '@/data/samples';
import { stepLine } from '@/widgets/graph/decimate';
import { formatTick, timeTicks } from '@/widgets/graph/ticks';
import { fitRange, wholeExtent, zoomedSpan } from '@/widgets/graph/y-range';

function samples(points: [time: number, value: number][]): Samples {
	const result = createSamples('number');
	for (const [time, value] of points) {
		result.push(time, value);
	}
	return result;
}

test('sparse samples are kept as is, starting from the held value before the view and holding the last one', () => {
	const line = stepLine(
		samples([
			[0, 1],
			[10, 2],
			[20, 3],
		]),
		{ start: 5, end: 30 },
		1000,
		25,
	);
	expect(line.xs).toEqual([0, 10, 20, 25]);
	expect(line.ys).toEqual([1, 2, 3, 3]);
	// The held point at the end isn't a logged sample
	expect(line.samples).toEqual([0, 1, 2]);
});

test("dense samples keep each pixel column's spike", () => {
	const points: [number, number][] = Array.from({ length: 1000 }, (_, index) => [index, 0]);
	points[500] = [500, 100];
	const line = stepLine(samples(points), { start: 0, end: 1000 }, 10, 1000);
	expect(Math.max(...line.ys.map(Number))).toBe(100);
	expect(line.samples).toEqual([]);
	// About four points per column, with up to two columns per pixel, instead of 1000 samples
	expect(line.xs.length).toBeLessThanOrEqual(85);
});

function pointsBetween(line: { xs: number[]; ys: (number | null)[] }, start: number, end: number) {
	return line.xs.map((x, index) => [x, line.ys[index]!]).filter(([x]) => x! >= start && x! < end);
}

test('lines break where the live session was disconnected, and stop at a gap with nothing after it', () => {
	const points = samples([
		[0, 1],
		[10, 2],
		[30, 3],
	]);
	const gaps = [
		{ start: 15, end: 30 },
		{ start: 35, end: 45 },
	];
	const line = stepLine(points, { start: 0, end: 50 }, 1000, 50, undefined, gaps);
	expect(line.xs).toEqual([0, 10, 15, 15, 30, 35, 35]);
	expect(line.ys).toEqual([1, 2, 2, null, 3, 3, null]);
});

test('lines break at undefined values until the next value, dense or not', () => {
	const sparse = stepLine(
		samples([
			[0, 1],
			[10, Number.NaN],
			[20, 3],
		]),
		{ start: 0, end: 30 },
		1000,
		30,
	);
	expect(sparse.xs).toEqual([0, 10, 10, 20, 30]);
	expect(sparse.ys).toEqual([1, 1, null, 3, 3]);

	const points: [number, number][] = Array.from({ length: 1000 }, (_, index) => [index, 1]);
	for (let index = 400; index < 600; index++) {
		points[index] = [index, Number.NaN];
	}
	const dense = stepLine(samples(points), { start: 0, end: 1000 }, 10, 1000);
	const breaks = dense.ys.filter((y) => y === null);
	expect(breaks).toHaveLength(1);
	expect(dense.xs[dense.ys.indexOf(null)]).toBe(400);
	// Nothing is drawn until the next value
	expect(dense.xs.find((x) => x > 400)).toBe(600);
	expect(dense.ys.at(-1)).toBe(1);
});

test("dense samples are thinned the same way after panning, so the line doesn't wobble", () => {
	const points: [number, number][] = Array.from({ length: 10_000 }, (_, index) => [index, Math.sin(index)]);
	const before = stepLine(samples(points), { start: 1000, end: 6000 }, 100, 10_000);
	const after = stepLine(samples(points), { start: 1010, end: 6010 }, 100, 10_000);
	expect(pointsBetween(after, 1100, 5900)).toEqual(pointsBetween(before, 1100, 5900));
});

test('ticks are spaced so labels fit, aligned to the start of the source', () => {
	expect(timeTicks({ start: 1_000_000, end: 11_000_000 }, 1_000_000, 500)).toEqual({
		times: [1_000_000, 3_000_000, 5_000_000, 7_000_000, 9_000_000, 11_000_000],
		spacing: 2_000_000,
	});
	// A 20 hour log zoomed all the way out still gets readable labels
	expect(timeTicks({ start: 0, end: 20 * 3_600_000_000 }, 0, 1000).spacing).toBe(2 * 3_600_000_000);
	expect(formatTick(66_000_000, 1_000_000, 5_000_000)).toBe('1:05');
	expect(formatTick(3_500_000, 1_000_000, 500_000)).toBe('0:02.5');
});

test('the y-axis never zooms in past a share of the range across the whole source', () => {
	// Noise around 0 in an entry that reaches 3000 elsewhere stays a flat line
	const [min, max] = fitRange([-0.001, 0.001], [-0.001, 3000]);
	expect(max - min).toBeGreaterThan(150);
	// An entry that's small everywhere is still fit closely
	const [smallMin, smallMax] = fitRange([-0.001, 0.001], [-0.002, 0.002]);
	expect(smallMax - smallMin).toBeLessThan(0.003);
});

test("the whole source's range includes samples the drawn line didn't read", () => {
	const points: [number, number][] = [
		[0, 50],
		[10, 1],
		[20, 2],
		[30, 3],
		[40, -70],
	];
	const zoomed = samples(points);
	expect(wholeExtent(zoomed, stepLine(zoomed, { start: 12, end: 22 }, 1000, 40).read)).toEqual([-70, 50]);

	const whole = samples(points);
	expect(wholeExtent(whole, stepLine(whole, { start: 0, end: 40 }, 1000, 40).read)).toEqual([-70, 50]);
	// Samples that arrive later are read
	whole.push(50, 99);
	expect(wholeExtent(whole)).toEqual([-70, 99]);
});

test('zooming a y-axis stops before its labels would run out of precision or grow huge', () => {
	const fitted: [number, number] = [1e9, 1e9 + 2];
	let span = 2;
	for (let step = 0; step < 1000; step++) {
		span = zoomedSpan([1e9, 1e9 + span], 0.5, fitted);
	}
	// Near 1e9, ticks across a thousandth of the fitted range would be too close together for doubles to tell apart
	expect(span).toBe(1);

	expect(zoomedSpan([0, 150], 2, [0, 2])).toBe(200);
	// Already zoomed out further than that, ex. before zooming into time, it doesn't jump in
	expect(zoomedSpan([0, 1000], 2, [0, 2])).toBe(1000);
	expect(zoomedSpan([0, 1000], 0.5, [0, 2])).toBe(500);
});

test('compressed runs preserve pixel extrema, gaps, and individual markers when zoomed in', () => {
	const points: [number, number][] = Array.from({ length: 3000 }, (_, i) => [i * 10, Number(i >= 1200)]);
	points[511] = [5110, 8];
	points[512] = [5120, -4];
	const dense = samples(points);
	const packed = packNumbers(
		Float64Array.from(points, ([t]) => t),
		Float64Array.from(points, ([, v]) => v),
	);
	for (const view of [
		{ start: 0, end: 30000 },
		{ start: 5100, end: 5200 },
		{ start: 811, end: 24123 },
	]) {
		for (const gaps of [[], [{ start: 2000, end: 3000 }]]) {
			expect(stepLine(packed, view, 500, 30000, undefined, gaps)).toEqual(
				stepLine(dense, view, 500, 30000, undefined, gaps),
			);
		}
	}
});

test('a wrap breaks the held step even inside one dense column', () => {
	const points = samples([
		[0, 178],
		[1, 179],
		[2, -179],
		[3, -178],
	]);
	for (const width of [1, 1000]) {
		const line = stepLine(points, { start: 0, end: 10 }, width, 10, undefined, [], 360);
		const gap = line.ys.indexOf(null);
		expect(line.xs.slice(gap - 1, gap + 2)).toEqual([2, 2, 2]);
		expect(line.ys.slice(gap - 1, gap + 2)).toEqual([179, null, -179]);
		expect(line.ys.at(-1)).toBe(-178);
	}
});

test('noise at a wrap stays bounded by the pixel count', () => {
	const points = samples(Array.from({ length: 10000 }, (_, i) => [i, 179 * (-1) ** i]));
	const line = stepLine(points, { start: 0, end: 10000 }, 10, 10000, undefined, [], 360);
	expect(line.ys.length).toBeLessThan(250);
	expect(line.ys).toContain(null);
	expect(line.ys.at(-1)).toBe(-179);
});
