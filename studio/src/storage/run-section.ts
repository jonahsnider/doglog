const month = new Intl.DateTimeFormat(undefined, { month: 'long' });

/** Compare local calendar days, including when the clocks change. */
export function runSectionFor(now = new Date()) {
	const year = now.getFullYear();
	const midnight = (offset: number) => new Date(year, now.getMonth(), now.getDate() + offset).getTime();
	const tomorrow = midnight(1);
	const today = midnight(0);
	const yesterday = midnight(-1);
	const sevenDaysAgo = midnight(-7);
	const thirtyDaysAgo = midnight(-30);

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
			if (start >= sevenDaysAgo) {
				return 'Previous 7 Days';
			}
			if (start >= thirtyDaysAgo) {
				return 'Previous 30 Days';
			}
		}
		const runYear = new Date(start).getFullYear();
		return runYear === year ? month.format(start) : String(runYear);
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
