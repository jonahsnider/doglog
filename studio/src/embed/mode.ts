// Whether this window is the embed page, see the embedding spec. Only plain modules here, persisted stores read it as
// they're created.

// Only the bundled Cloud window persists its session and team data. The widget window stays an embed.
export const iosCloud =
	import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1' && typeof location !== 'undefined' && location.search === '?cloud';

/**
 * Public embeds keep nothing on the device and get everything they show from the host page. Production builds the embed page
 * separately, so code only the full app uses is left out of it, and the dev server checks the page's path instead.
 */
export const embedded = import.meta.env.DEV
	? !STUDIO_NATIVE && typeof location !== 'undefined' && location.pathname.replace(/\/$/u, '') === '/embed'
	: STUDIO_EMBED && !iosCloud;

export const supportsExtensions = !STUDIO_SYSTEMCORE && !embedded && import.meta.env.VITE_DOGLOG_IOS_RENDERER !== '1';
