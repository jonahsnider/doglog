import { expect, test } from 'vite-plus/test';
import { aprilTagFamilies } from '@/three/apriltag-patterns';
import { detectTags } from '@/widgets/video/detect-tags';

const { patterns, squares } = aprilTagFamilies.tag36h11;
const width = 320;
const height = 200;
const gamma = 2.2;

/** A frame showing a tag with its center at 160, 100, its black square `size` pixels across, turned clockwise */
function frame(id: number, size: number, turn: number, contrast = 160) {
	const payload = squares - 2;
	const isWhite = (x: number, y: number) => {
		const column = Math.floor((x / size + 0.5) * squares) - 1;
		const row = Math.floor((y / size + 0.5) * squares) - 1;
		if (Math.min(column, row) < -1 || Math.max(column, row) > payload) {
			return true;
		}
		return (
			Math.min(column, row) >= 0 && Math.max(column, row) < payload && patterns[id]![row * payload + column] === '1'
		);
	};
	const data = new Uint8ClampedArray(width * height * 4);
	const samples = [0.125, 0.375, 0.625, 0.875];
	for (let i = 0; i < width * height; i++) {
		let light = 0;
		for (const dx of samples) {
			for (const dy of samples) {
				const x = (i % width) + dx - 160;
				const y = Math.floor(i / width) + dy - 100;
				const right = x * Math.cos(turn) + y * Math.sin(turn);
				const down = y * Math.cos(turn) - x * Math.sin(turn);
				// The wall past the tag's white border is gray
				const white = Math.max(Math.abs(right), Math.abs(down)) > size * 0.7 ? 0.5 : Number(isWhite(right, down));
				// A camera's pixels average light, before it's encoded as brightness
				light += (40 + white * contrast) ** gamma / samples.length ** 2;
			}
		}
		data.fill(light ** (1 / gamma), i * 4, i * 4 + 4);
	}
	return { data, width, height };
}

test.each([14, 26])('finds a turned tag %i pixels across and its corners within a fraction of a pixel', (size) => {
	const turn = 0.3;
	const tags = detectTags(frame(12, size, turn), [11, 12]);
	expect(tags.map((tag) => tag.id)).toEqual([12]);
	const half = size / 2;
	const expected = [
		[-half, -half],
		[half, -half],
		[half, half],
		[-half, half],
	].map(([x, y]) => [160 + x! * Math.cos(turn) - y! * Math.sin(turn), 100 + x! * Math.sin(turn) + y! * Math.cos(turn)]);
	for (const [i, { x, y }] of tags[0]!.corners.entries()) {
		expect(Math.hypot(x - expected[i]![0]!, y - expected[i]![1]!)).toBeLessThan(0.35);
	}
});

test('finds a faint tag', () => {
	expect(detectTags(frame(12, 26, 0.3, 30), [12]).map((tag) => tag.id)).toEqual([12]);
});
