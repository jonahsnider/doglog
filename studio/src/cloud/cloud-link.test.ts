import { expect, test } from 'vite-plus/test';
import {
	desktopCloudLink,
	browserSignInUrl,
	resumeCloudLink,
	cloudLinkTarget,
	takeTeamResult,
	teamProofKey,
} from './cloud-link';
import { createTeamSecret, secretLink } from './team-secret';

test('native Cloud links keep the invite and key separate through routing', () => {
	const origin = 'https://doglog.studio';
	const secret = createTeamSecret();
	const hash = `secret=${secret}`;
	expect(cloudLinkTarget(secretLink(origin, secret, 'a+b'))).toEqual({ to: '/cloud', search: { invite: 'a+b' }, hash });
	expect(cloudLinkTarget(secretLink(origin, secret))).toEqual({ to: '/cloud', search: {}, hash });
	expect(cloudLinkTarget(`${origin}/cloud?invite=abc&secret=${secret}#secret=bad`)).toEqual({
		to: '/cloud',
		search: { invite: 'abc' },
		hash: '',
	});
	expect(() => cloudLinkTarget('https://doglog.studio.example/cloud?invite=abc')).toThrow('Invalid Cloud link.');
	expect(() => cloudLinkTarget('https://doglog.studio/logs?invite=abc')).toThrow('Invalid Cloud link.');
});

test('browser sign-in returns to the original invite without sending it or the key to Cloud', () => {
	const secret = createTeamSecret();
	const link = new URL(secretLink('https://doglog.studio', secret, 'example'));
	const callback = new URL(browserSignInUrl(link));
	expect(callback.href).not.toContain(secret);
	expect(callback.href).not.toContain('example');
	expect(resumeCloudLink(new URL('https://doglog.studio/?cloudReturn=other'))).toBeUndefined();
	callback.searchParams.set('convexAuthCode', 'code');
	const resumed = resumeCloudLink(new URL(callback));
	expect(resumed?.searchParams.get('browser')).toBe('true');
	expect(resumed?.pathname).toBe('/cloud');
	expect(resumed?.hash).toBe(link.hash);
	expect(resumed?.searchParams.get('invite')).toBe('example');
	expect(resumed?.searchParams.get('convexAuthCode')).toBe('code');
	expect(resumeCloudLink(callback)).toBeUndefined();
});

test('desktop links carry only the invite and key and work independently', () => {
	const secret = createTeamSecret();
	const hash = `secret=${secret}`;
	const link = desktopCloudLink('a+b', `${hash}&extra=ignored`);
	expect(link).toBe(`doglog://cloud?invite=a%2Bb#${hash}`);
	expect(cloudLinkTarget(link)).toEqual({ to: '/cloud', search: { invite: 'a+b' }, hash });
	expect(cloudLinkTarget(desktopCloudLink(undefined, hash))).toEqual({ to: '/cloud', search: {}, hash });
	expect(cloudLinkTarget(desktopCloudLink('abc', ''))).toEqual({ to: '/cloud', search: { invite: 'abc' }, hash: '' });
	expect(() => cloudLinkTarget('doglog://cloud/other?invite=abc')).toThrow('Invalid Cloud link.');
});

test('team verification returns to the initiating tab without passing the result to personal sign-in', () => {
	const callback = new URL(browserSignInUrl(new URL('https://doglog.studio/cloud')));
	sessionStorage.setItem(teamProofKey, 'local-proof');
	callback.searchParams.set('teamCode', 'ticket');
	expect(resumeCloudLink(new URL('https://doglog.studio/?cloudReturn=wrong&teamCode=ticket'))).toBeUndefined();
	expect(takeTeamResult()).toBeUndefined();
	expect(resumeCloudLink(callback)?.href).toBe('https://doglog.studio/cloud?browser=true');
	expect(takeTeamResult()).toEqual({ proof: 'local-proof', code: 'ticket' });
	expect(takeTeamResult()).toBeUndefined();
});
