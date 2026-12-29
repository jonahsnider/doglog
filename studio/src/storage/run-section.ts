const day = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const datedYear = new Intl.DateTimeFormat(undefined, {
	weekday: 'long',
	month: 'long',
	day: 'numeric',
	year: 'numeric',
});

/** Compare local calendar days, including when the clocks change. */
export function runSectionFor(now = new Date()) {
	const year = now.getFullYear();
	const midnight = (offset: number) => new Date(year, now.getMonth(), now.getDate() + offset).getTime();
	const tomorrow = midnight(1);
	const today = midnight(0);
	const yesterday = midnight(-1);

	return (start: number): string => {
		if (start === 0) {
			return 'No date';
		}
		if (start < tomorrow) {
			if (start >= today) {
				return 'Today';
			}
			if (start >= yesterday) {
				return 'Yesterday';
			}
		}
		return (new Date(start).getFullYear() === year ? day : datedYear).format(start);
	};
}

/** Recompute relative headings when an open viewer crosses local midnight. */
export function onDayChange(refresh: () => void) {
	let timer: ReturnType<typeof setTimeout>;
	function schedule() {
		const now = new Date();
		const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
		timer = setTimeout(() => {
			refresh();
			schedule();
		}, next.getTime() - now.getTime());
	}
	schedule();
	return () => clearTimeout(timer);
}
