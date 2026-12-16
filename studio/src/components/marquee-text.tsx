import * as stylex from '@stylexjs/stylex';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { reducesMotion } from '@/lib/motion';

/** Scroll speed in pixels per second */
const speed = 80;
/** How long to wait at each end before scrolling back, in milliseconds */
const pause = 500;

const styles = stylex.create({
	text: {
		display: 'block',
		overflow: 'hidden',
		whiteSpace: 'nowrap',
		textOverflow: 'ellipsis',
	},
	// The ellipsis would cover the end of the text while it's scrolled into view
	scrolling: {
		textOverflow: 'clip',
	},
});

/** Truncates `children` to one line, and scrolls back and forth to show the rest while hovered */
export function MarqueeText({
	fade = false,
	xstyle,
	children,
}: {
	fade?: boolean;
	xstyle?: stylex.StyleXStyles;
	children: ReactNode;
}) {
	const ref = useRef<HTMLSpanElement>(null);
	const [hovered, setHovered] = useState(false);

	useEffect(() => {
		const element = ref.current;
		if (!hovered || !element) {
			return undefined;
		}

		let position = 0;
		let direction = 1;
		let pausedUntil = performance.now() + pause;
		let previous = performance.now();
		// 0 while stopped, frame IDs are above 0
		let frame = 0;
		const step = (now: number) => {
			// Measured every frame since the content can change size, ex. an entry name's prefix growing on hover
			const distance = element.scrollWidth - element.clientWidth;
			if (now >= pausedUntil) {
				position = Math.min(Math.max(position + (direction * speed * (now - previous)) / 1000, 0), distance);
				if (position === (direction === 1 ? distance : 0)) {
					direction = -direction;
					pausedUntil = now + pause;
				}
			}
			previous = now;
			element.scrollLeft = position;
			// Text that fits stops measuring until a transition or resize changes its size, so a pointer resting on it is idle
			const resizing = element.getAnimations({ subtree: true }).some((animation) => animation instanceof CSSTransition);
			frame = 0;
			if (distance > 0 || resizing) {
				frame = requestAnimationFrame(step);
			}
		};
		const start = () => {
			if (frame === 0) {
				previous = performance.now();
				frame = requestAnimationFrame(step);
			}
		};
		start();
		element.addEventListener('transitionrun', start);
		const observer = new ResizeObserver(start);
		observer.observe(element);

		return () => {
			observer.disconnect();
			element.removeEventListener('transitionrun', start);
			cancelAnimationFrame(frame);
			element.scrollLeft = 0;
		};
	}, [hovered]);

	const props = stylex.props(styles.text, hovered && styles.scrolling, xstyle);
	return (
		<span
			ref={ref}
			{...props}
			className={fade && !hovered ? `${props.className} overflow-fade` : props.className}
			onPointerEnter={() => setHovered(!reducesMotion())}
			onPointerLeave={() => setHovered(false)}
		>
			{children}
		</span>
	);
}
