import { inviteTokenPattern } from '@doglog/studio/link-previews/invite-link-preview.ts';
import { renderPreviewImage } from '@doglog/studio/link-previews/preview-image.tsx';
import { ConvexHttpClient } from 'convex/browser';
import { defineHandler } from 'void';
import { api } from '../../../convex/_generated/api';

const convexUrl = import.meta.env['VITE_CONVEX_URL'] ?? 'https://convex.doglog.studio';
const genericImageUrl = 'https://doglog.studio/og.png';

export const GET = defineHandler(async (c) => {
	// Keep the token in the query string so error reports omit it.
	const token = c.req.query('invite') ?? '';
	if (!inviteTokenPattern.test(token)) {
		return c.redirect(genericImageUrl);
	}
	const client = new ConvexHttpClient(convexUrl, { logger: false });
	const team = await client.query(api.invites.preview, { token }).catch(() => null);
	if (team === null) {
		return c.redirect(genericImageUrl);
	}
	return c.body(await renderPreviewImage(team.teamName, { label: 'Team invite' }), 200, {
		'Content-Type': 'image/png',
		// Recheck the invite on every fetch in case an admin revoked it.
		'Cache-Control': 'private, no-store',
	});
});
