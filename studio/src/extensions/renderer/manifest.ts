// What Studio's build of the widgets lists, apart from `protocol.ts` so the build can import it

/** Changes when an older Studio can't show widgets built for these messages, ex. a tab still open after an update */
export const rendererProtocol = 1;

/** Studio's build of the widgets, see `vite.widgets.config.ts` */
export type RendererManifest = {
	readonly protocol: number;
	readonly entry: string;
	readonly css: string;
	/** `@property` rules, which only work in the document's own stylesheets */
	readonly properties: string;
	readonly fonts: readonly { readonly file: string; readonly family: string; readonly weight: string }[];
	readonly chunks: Readonly<Record<string, RendererChunk>>;
	/** Where to get each file a frame can ask for: with the widgets, in the app's own `assets` folder, or from the website */
	readonly files: Readonly<Record<string, 'widgets' | 'app' | 'website'>>;
};

export type RendererChunk = {
	/** Chunks its code imports */
	readonly imports: readonly string[];
	/** Only has dependencies' code, so every scope in a frame uses one copy, see `loader.js` */
	readonly shared: boolean;
};
