import { iosCloud } from '@/embed/mode';
import { ConvexReactClient } from 'convex/react';

// Connects the first time it's used, so signed-out users don't connect to Cloud. Creating it has no side effects, so
// builds that never use it, ex. the embed page's, leave out Convex's client.
// oxlint-disable-next-line no-inline-comments -- Bundlers only read pure annotations right before the call
export const cloudClient = /* @__PURE__ */ new ConvexReactClient(
	STUDIO_SYSTEMCORE ? location.origin : import.meta.env.VITE_CONVEX_URL,
);

/** The website the desktop app uses to sign in to Cloud through the browser. */
export const studioWebsiteOrigin = import.meta.env.DEV ? 'https://doglog.studio.localhost' : 'https://doglog.studio';

/** The origin Cloud links open in, the website even from the desktop app, which pastes them instead */
export const linkOrigin = STUDIO_NATIVE || iosCloud ? studioWebsiteOrigin : location.origin;
