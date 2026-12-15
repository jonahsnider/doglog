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
		home: { render: component('./src/components/Home.astro') },
	},
});
