import { useEffect, useState } from 'react';

let probe: CanvasRenderingContext2D | null | undefined;

/**
 * A CSS color as `#rrggbb`, which three.js understands, ex. for `var(--color-accent)`. Theme colors use color spaces and
 * functions three.js can't parse, so the color is resolved by the browser and drawn to a pixel to read it back.
 */
function resolveColor(css: string, backdrop?: string): string {
	const element = document.createElement('span');
	element.style.color = css;
	element.style.backgroundColor = backdrop ?? '';
	document.body.append(element);
	const computed = getComputedStyle(element);
	const color = computed.color;
	const background =
		backdrop === undefined ? getComputedStyle(document.body).backgroundColor : computed.backgroundColor;
	element.remove();

	probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
	if (!probe) {
		return '#808080';
	}
	probe.fillStyle = background;
	probe.fillRect(0, 0, 1, 1);
	probe.fillStyle = color;
	probe.fillRect(0, 0, 1, 1);
	const [red = 0, green = 0, blue = 0] = probe.getImageData(0, 0, 1, 1).data;
	return `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

/** A CSS color for three.js, blended over the backdrop or page background and updated when the theme changes */
export function useThemeColor(css: string, backdrop?: string): string {
	const [resolved, setResolved] = useState(() => resolveColor(css, backdrop));

	useEffect(() => {
		const update = () => setResolved(resolveColor(css, backdrop));
		update();
		// The theme changes the `dark` class on the root, and the generated colors in a style element in the head. Split panes
		// in the native apps have their own surface color.
		const observer = new MutationObserver(update);
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['class', 'style', 'data-native-split'],
		});
		observer.observe(document.head, { childList: true, subtree: true, characterData: true });
		return () => observer.disconnect();
	}, [css, backdrop]);

	return resolved;
}
