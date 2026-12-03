// Whether this window is the embed page, see the embedding spec. Only plain modules here, persisted stores read it as
// they're created.

/**
 * Embeds keep nothing on the device and get everything they show from the host page. Production builds the embed page
 * separately, so code only the full app uses is left out of it, and the dev server checks the page's path instead.
 */
export const embedded = import.meta.env.DEV
	? !STUDIO_DESKTOP && typeof location !== 'undefined' && location.pathname.replace(/\/$/u, '') === '/embed'
	: STUDIO_EMBED;
