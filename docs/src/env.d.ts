/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />
/// <reference types="@unplugin-pwa/core/info" />
/// <reference types="@unplugin-pwa/core/vanillajs" />
/// <reference types="@unplugin-pwa/core/pwa-assets" />

declare module 'interestfor';

// Starlight's SiteTitle and SocialIcons import these virtual modules.
declare module 'virtual:starlight/user-config' {
	const config: import('@astrojs/starlight/types').StarlightConfig;
	export default config;
}

declare module 'virtual:starlight/user-images' {
	export const logos: { dark?: ImageMetadata; light?: ImageMetadata };
}
