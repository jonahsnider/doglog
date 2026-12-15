/** Size the mask to the viewport but paint it on the rows, leaving the background and native scrollbar intact. */
export function scrollFade(viewport: HTMLElement | null) {
	if (!viewport) {
		return undefined;
	}
	const observer = new ResizeObserver(([entry]) => {
		viewport.style.setProperty('--scroll-fade-height', `${entry!.contentRect.height}px`);
	});
	observer.observe(viewport);
	return () => observer.disconnect();
}
