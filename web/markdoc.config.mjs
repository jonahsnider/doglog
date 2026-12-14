import { component, defineMarkdocConfig } from '@astrojs/markdoc/config';
import starlightMarkdoc from '@astrojs/starlight-markdoc';
import { systemcoreUrl } from './src/systemcore.mjs';

export default defineMarkdocConfig({
	extends: [starlightMarkdoc()],
	variables: { systemcoreUrl },
	tags: {
		caveat: {
			render: component('./src/components/Caveat.astro'),
			attributes: { note: { type: String, required: true } },
		},
		downloads: { render: component('./src/components/Downloads.astro') },
		product: {
			render: component('./src/components/Product.astro'),
			attributes: {
				title: { type: String, required: true, matches: ['DogLog', 'DogLog Studio'] },
				subtitle: { type: String, required: true },
			},
		},
	},
});
