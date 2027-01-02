import { createDetector } from '@jinsa/matar';

/** A tag found in an image, with its black square's corners clockwise from the top left, in pixels */
export type DetectedTag = { id: number; corners: { x: number; y: number }[] };

/** Enlarging the image finds tags across the field, which are only a few pixels per square, and steadies corners */
const scale = 2;

/** An image's brightness, enlarged by blending neighboring pixels */
function enlargedGray({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>) {
	const gray = new Uint8Array(width * scale * height * scale);
	const at = (x: number, y: number) => {
		const i = (Math.min(y, height - 1) * width + Math.min(x, width - 1)) * 4;
		return 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
	};
	for (let i = 0; i < gray.length; i++) {
		// Line up the centers of pixels, not their corners
		const x = Math.max(((i % (width * scale)) + 0.5) / scale - 0.5, 0);
		const y = Math.max((Math.floor(i / (width * scale)) + 0.5) / scale - 0.5, 0);
		const left = Math.floor(x);
		const top = Math.floor(y);
		const above = at(left, top) * (left + 1 - x) + at(left + 1, top) * (x - left);
		const below = at(left, top + 1) * (left + 1 - x) + at(left + 1, top + 1) * (x - left);
		gray[i] = above * (top + 1 - y) + below * (y - top);
	}
	return gray;
}

/** Finds the tag36h11 tags with the given IDs in an image, each at most once */
export function detectTags(image: Pick<ImageData, 'data' | 'width' | 'height'>, ids: readonly number[]): DetectedTag[] {
	const width = image.width * scale;
	const height = image.height * scale;
	const detector = createDetector({ width, height, family: 'tag36h11', ids, decimate: 1 });
	return detector.detect({ width, height, data: enlargedGray(image) }).map(({ id, corners }) => ({
		id,
		// The detector counts from the center of the first pixel, not its corner
		corners: corners.map(([x, y]) => ({ x: (x + 0.5) / scale, y: (y + 0.5) / scale })),
	}));
}
