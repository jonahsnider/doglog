import { defineCollection } from 'astro:content';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { changelogsLoader } from 'starlight-changelogs/loader';

const changelogs = changelogsLoader([
	{
		provider: 'conventional-changelog',
		base: 'reference/changelog',
		changelog: '../CHANGELOG.md',
	},
	{
		provider: 'conventional-changelog',
		base: 'studio/changelog',
		changelog: '../studio/CHANGELOG.md',
	},
]);

export const collections = {
	docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
	changelogs: defineCollection({
		loader: {
			...changelogs,
			load(context) {
				return changelogs.load({
					...context,
					renderMarkdown(content, options) {
						return context.renderMarkdown(content.replaceAll('* **studio:** ', '* '), options);
					},
				});
			},
		},
	}),
};
