import type * as icons from '../src/widgets/icons.ts';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { runnerImport } from 'vite';
import svgr from 'vite-plugin-svgr';

// Both native apps tint these masks. Render the web components at 4x the standard icon size.
const output = resolve(process.argv[2], 'icons');
await mkdir(output, { recursive: true });
const {
	module: { widgetIcons, LayoutDashboardIcon, ListPlusIcon },
} = await runnerImport<typeof icons>('./src/widgets/icons.ts', {
	plugins: [svgr()],
	resolve: { alias: { '@': resolve('src') } },
});
await Promise.all(
	Object.entries({ dashboard: LayoutDashboardIcon, noEntries: ListPlusIcon, ...widgetIcons }).map(([name, Icon]) => {
		const svg = renderToStaticMarkup(createElement(Icon));
		return sharp(Buffer.from(svg), { density: 288 })
			.png()
			.toFile(resolve(output, `${name}.png`));
	}),
);
