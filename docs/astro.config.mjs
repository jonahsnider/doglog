import markdoc from '@astrojs/markdoc';
import starlight from '@astrojs/starlight';
import team581Theme from '@team581/starlight-theme';
import { AstroPWAIntegration } from '@vite-pwa/astro';
import { defineConfig, sharpImageService } from 'astro/config';
import starlightChangelogs from 'starlight-changelogs';
import starlightOpenAPI, { openAPISidebarGroups } from 'starlight-openapi';

// https://astro.build/config
export default defineConfig({
	site: 'https://doglog.dev',
	image: { service: sharpImageService({ webp: { lossless: true } }) },
	trailingSlash: 'never',
	integrations: [
		starlight({
			title: 'DogLog Docs',
			customCss: ['./src/screenshots.css'],
			plugins: [
				team581Theme(),
				starlightChangelogs(),
				starlightOpenAPI([
					{
						base: 'studio/http-api/reference',
						schema: 'https://api.doglog.studio/v1/openapi.json',
						sidebar: { label: 'Cloud API reference', operations: { labels: 'path', badges: true } },
					},
				]),
			],
			favicon: '/favicon.ico',
			social: [
				{
					href: 'https://github.com/jonahsnider/doglog',
					icon: 'github',
					label: 'GitHub',
				},
			],
			logo: {
				alt: 'DogLog logo',
				src: './public/logo.svg',
			},
			sidebar: [
				{
					label: 'DogLog library',
					items: [
						'getting-started/installation',
						'getting-started/usage',
						'getting-started/faq',
						{
							label: 'Guides',
							collapsed: true,
							items: [
								'guides/updating',
								'guides/formatting-a-usb-drive',
								'guides/logging-commands',
								'guides/extending-the-logger',
							],
						},
						{
							label: 'Reference',
							collapsed: true,
							items: [
								'reference/configuring',
								'reference/convenience-features',
								'reference/faults',
								'reference/tunable-values',
								{ slug: 'reference/computed-entries', label: 'Computed entry formulas' },
								{ label: 'Javadoc', link: 'https://javadoc.doglog.dev' },
							],
						},
						{ label: 'Changelog', link: '/reference/changelog' },
					],
				},
				{
					label: 'DogLog Studio',
					items: [
						'studio/getting-started',
						{
							label: 'Dashboards',
							items: ['studio/computed-entries', 'studio/sharing'],
						},
						{
							label: 'Live data and simulation',
							items: [
								'studio/live',
								'studio/relay',
								'studio/simulator',
								'studio/browser-connections',
								'studio/connection-warning',
							],
						},
						{ label: 'Robot setup', items: ['studio/systemcore', 'studio/robot-model', 'studio/phoenix-devices'] },
						{
							label: 'Account and privacy',
							collapsed: true,
							items: ['studio/privacy', 'studio/delete-cloud-account'],
						},
						{ label: 'Changelog', link: '/studio/changelog' },
					],
				},
				{
					label: 'Integrations',
					items: [
						'guides/connecting-an-ai-agent',
						'reference/ai-agent-commands',
						{
							label: 'Studio extensions',
							items: [
								'studio/extensions',
								'studio/extensions/pages',
								'studio/extensions/ui',
								'studio/extensions/robots',
								'studio/extensions/intents',
								'studio/extensions/resources',
								'studio/extensions/log-parsers',
								'studio/extensions/publishing',
								'studio/extensions/reference',
								'studio/extensions/ui-reference',
							],
						},
						'studio/http-api',
						...openAPISidebarGroups,
					],
				},
			],
			components: {
				Head: './src/components/PwaHead.astro',
				SiteTitle: './src/components/SiteTitle.astro',
				SocialIcons: './src/components/SocialIcons.astro',
			},
		}),
		markdoc(),
		AstroPWAIntegration({
			base: '/',
			scope: '/',
			registerType: 'autoUpdate',
			strategies: 'buildSW',
			buildSW: {
				swSrc: 'src/sw.js',
				globPatterns: ['**/*'],
				// Studio fetches the demo log itself, docs visitors don't need it offline
				globIgnores: ['**/_headers', '**/manifest.webmanifest', 'demo/**'],
			},
			manifest: {
				name: 'DogLog Docs',
				short_name: 'DogLog',
				background_color: '#ffffff',
				description: 'Simpler logging for FRC, DogLog is the easiest way to add logging to your robot code',
				theme_color: '#460b05',
				lang: 'en',
				display: 'minimal-ui',
				id: 'doglog.dev',
				start_url: '/',
				orientation: 'any',
			},
			pwaAssets: {
				config: true,
			},
			experimental: {
				directoryAndTrailingSlashHandler: true,
			},
		}),
	],
	redirects: {
		'/guides/command-outcomes': '/guides/logging-commands',
		'/guides/faults': '/reference/faults',
		'/guides/tunable-values': '/reference/tunable-values',
	},
});
