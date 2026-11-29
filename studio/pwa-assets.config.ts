import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

export default defineConfig({
	headLinkOptions: {
		preset: '2023',
	},
	preset: {
		...minimal2023Preset,
		transparent: {
			...minimal2023Preset.transparent,
			padding: 0,
		},
		maskable: { sizes: [] },
		apple: {
			...minimal2023Preset.apple,
			padding: 0,
			resizeOptions: { background: '#591616' },
		},
	},
	images: ['public/logo.svg'],
});
