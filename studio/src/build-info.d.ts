/** Studio's version from `package.json`, replaced at build time */
declare const STUDIO_VERSION: string;
/** Short hash of the desktop or iOS app build's commit, replaced at build time */
declare const STUDIO_NATIVE_COMMIT: string | null;
/** Whether Vite is targeting a native app, the desktop or iOS app, which has Tauri's APIs instead of a browser's limits */
declare const STUDIO_NATIVE: boolean;
/** Whether Vite is targeting the desktop app for Windows, macOS, or Linux, with windows, a menu bar, and an updater */
declare const STUDIO_DESKTOP: boolean;
/** Whether Vite is targeting the iOS app, for iPhone and iPad */
declare const STUDIO_IOS: boolean;
/** Whether this is the embed page's build, see `src/embed/mode.ts` */
declare const STUDIO_EMBED: boolean;
declare const STUDIO_SYSTEMCORE: boolean;

interface ImportMetaEnv {
	readonly VITE_DOGLOG_IOS_RENDERER?: string;
	readonly VITE_CONVEX_URL: string;
	readonly VITE_DOGLOG_LOCAL_PREVIEW?: string;
}
