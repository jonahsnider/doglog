import { animate } from 'motion/mini';
import { duration, easing, reducesMotion } from '@/lib/motion';

/** Keep the two tracks aligned as the loading fill gives way to the log's data. */
export function morphTrack(bar: HTMLElement) {
	const row = bar.querySelector<HTMLElement>('[data-log-progress]');
	// Fast loads finish before the progress row fades in.
	if (!row || reducesMotion() || getComputedStyle(row).opacity === '0') {
		return undefined;
	}
	const progress = row.querySelector<HTMLElement>('[data-themed-progress]');
	const scrubber = bar.querySelector<HTMLElement>('[data-scrubber-bar]');
	if (!progress || !scrubber) {
		return undefined;
	}

	const from = progress.getBoundingClientRect();
	const to = scrubber.getBoundingClientRect();
	if (!from.width || !to.width) {
		return undefined;
	}

	// Transforms scale around the center. Only move the painted bars, leaving the seek target in place.
	const x = to.left - from.left + (to.width - from.width) / 2;
	const y = to.top - from.top + (to.height - from.height) / 2;
	const transition = { delay: duration.fastMin, duration: duration.fast, ease: easing.move };
	const end = `translate(${x}px, ${y}px) scaleX(${to.width / from.width})`;
	const start = `translate(${-x}px, ${-y}px) scaleX(${from.width / to.width})`;
	const outgoing = animate(progress, { transform: ['none', end] }, transition);
	const incoming = animate(scrubber, { transform: [start, 'none'] }, transition);
	return () => {
		outgoing.cancel();
		incoming.cancel();
	};
}
