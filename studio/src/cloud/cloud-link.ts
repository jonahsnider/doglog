import type { RegisteredRouter } from '@tanstack/react-router';
import { linkSecret } from './team-secret';

export function desktopCloudLink(invite: string | undefined, hash: string) {
	const url = new URL('doglog://cloud');
	if (invite !== undefined) {
		url.searchParams.set('invite', invite);
	}
	const secret = linkSecret(hash);
	if (secret !== undefined) {
		url.hash = `secret=${secret}`;
	}
	return url.href;
}

export function cloudLinkTarget(link: string) {
	const url = new URL(link);
	const website = url.origin === 'https://doglog.studio' && url.pathname === '/cloud';
	const desktop = url.protocol === 'doglog:' && url.host === 'cloud' && url.pathname === '';
	if ((!website && !desktop) || url.username !== '' || url.password !== '') {
		throw new Error('Invalid Cloud link.');
	}
	// react-doctor-disable-next-line react-doctor/url-prefilled-privileged-action -- JoinTeam previews the invite. Cloud validates it when the user clicks Join team.
	const invite = url.searchParams.get('invite');
	const secret = linkSecret(url.hash);
	return {
		to: '/cloud' as const,
		search: invite === null ? {} : { invite },
		hash: secret === undefined ? '' : `secret=${secret}`,
	};
}

export function openCloudLink(router: RegisteredRouter, link: string) {
	return router.navigate(cloudLinkTarget(link));
}

// OAuth sends the return URL to Cloud. Keep the link in this tab and return to a path the OS won't open in the app.
const pendingLink = 'cloud-sign-in-link';
export const teamProofKey = 'cloud-team-proof';

// Keep the one-time code out of router history. Only the signed-in Team section can redeem it.
let teamResult: { proof: string; code: string } | undefined;
export function takeTeamResult() {
	const result = teamResult;
	teamResult = undefined;
	return result;
}

export function browserSignInUrl(url: URL) {
	if (url.pathname !== '/cloud') {
		return url.href;
	}
	const id = crypto.randomUUID();
	url.searchParams.set('cloudReturn', id);
	sessionStorage.setItem(pendingLink, url.href);
	return new URL(`/?cloudReturn=${id}`, url).href;
}

export function resumeCloudLink(callback: URL) {
	const id = callback.searchParams.get('cloudReturn');
	if (callback.pathname !== '/' || id === null) {
		return undefined;
	}
	const link = URL.parse(sessionStorage.getItem(pendingLink) ?? '');
	if (link === null || link.searchParams.get('cloudReturn') !== id) {
		return undefined;
	}
	sessionStorage.removeItem(pendingLink);
	const proof = sessionStorage.getItem(teamProofKey);
	sessionStorage.removeItem(teamProofKey);
	if (proof !== null && (callback.searchParams.has('teamCode') || callback.searchParams.has('teamError'))) {
		teamResult = { proof, code: callback.searchParams.get('teamCode') ?? '' };
		callback.searchParams.delete('teamCode');
		callback.searchParams.delete('teamError');
	}
	callback.pathname = '/cloud';
	callback.searchParams.delete('cloudReturn');
	callback.searchParams.set('browser', 'true');
	const invite = link.searchParams.get('invite');
	if (invite !== null) {
		callback.searchParams.set('invite', invite);
	}
	callback.hash = link.hash;
	return callback;
}
