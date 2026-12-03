/** Studio's version from `package.json`, replaced at build time */
declare const STUDIO_VERSION: string;
/** Short hash of the desktop build's commit, replaced at build time */
declare const STUDIO_DESKTOP_COMMIT: string | null;
/** Whether Vite is targeting the desktop app */
declare const STUDIO_DESKTOP: boolean;
/** Whether this is the embed page's build, see `src/embed/mode.ts` */
declare const STUDIO_EMBED: boolean;

interface ImportMetaEnv {
	readonly VITE_CONVEX_URL: string;
	readonly VITE_DOGLOG_LOCAL_PREVIEW?: string;
}
