import { logLinkPreview, runLinkPreview } from '@doglog/studio/link-previews/log-link-preview.ts';
import { renderPreviewImage } from '@doglog/studio/link-previews/preview-image.tsx';
import { defineHandler } from 'void';

const genericImageUrl = 'https://doglog.studio/og.png';

/** Previews of links to runs and files in a team's storage, made from the link alone */
export const GET = defineHandler(async (c) => {
	const path = c.req.query('path') ?? '';
	const run = c.req.query('run');
	if (run === undefined ? path === '' || path.length > 1024 : run.length > 100) {
		return c.redirect(genericImageUrl);
	}
	const { title, ...rest } = run === undefined ? logLinkPreview(path) : runLinkPreview(run);
	return c.body(await renderPreviewImage(title, rest), 200, {
		'Content-Type': 'image/png',
		// A day, so changes to how previews look reach link previewers' caches
		'Cache-Control': 'public, max-age=86400',
	});
});
