// The native apps' side of signing in. The OS's sheet runs passkeys when the build is entitled to, see
// `cloud_sign_in_apple.rs`, otherwise sign-in runs on Studio's website, see sign-in-handoff.ts.
import type { OauthFlowError, UseOauthSignInReturn } from '@convex-dev/auth/methods/oauth/react';
import type { PasskeyCeremonies } from '@convex-dev/auth/methods/username-passkey/react-custom';
import { createAtom } from '@tanstack/store';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import * as z from 'zod';
import { studioWebsiteOrigin } from './deployment';
import { authenticationResponse, registrationResponse } from './passkey-ceremonies';
import { codeFromLink, createHandoffKey, openSignInResult } from './sign-in-handoff';

declare const webkit: { messageHandlers: { cloudSignIn: { postMessage(url: string): Promise<string | undefined> } } };

/** Whether a sign-in is waiting on the browser */
export const browserSignInStore = createAtom(false);

let pending: { cancel: () => void; enterCode: (code: string) => Promise<boolean> } | undefined;

export function cancelBrowserSignIn() {
	pending?.cancel();
}

/** Finishes the sign-in with the code the browser shows, resolving with whether the code was for it */
export async function enterSignInCode(code: string) {
	return (await pending?.enterCode(code)) ?? false;
}

/**
 * Runs `start` with the key the browser encrypts its result to, and resolves with the result once its
 * `doglog://sign-in` link arrives or the user enters its code, or `undefined` if the sign-in is canceled. Starting
 * another sign-in cancels this one.
 */
async function signInInBrowser(start: (key: string) => Promise<URL>): Promise<unknown> {
	cancelBrowserSignIn();
	const { privateKey, publicKey, encoded } = await createHandoffKey();
	// The iOS sheet returns the callback directly to the requesting page.
	if (!STUDIO_NATIVE) {
		const url = await start(encoded);
		// oxlint-disable-next-line unicorn/require-post-message-target-origin -- A native script handler
		const link = await webkit.messageHandlers.cloudSignIn.postMessage(url.href);
		return link === undefined ? undefined : openSignInResult(codeFromLink(link), privateKey, publicKey);
	}
	let settle: ((value: unknown) => void) | undefined;
	const result = new Promise<unknown>((resolve) => {
		settle = resolve;
	});
	const enterCode = (code: string) =>
		openSignInResult(code, privateKey, publicKey).then(
			(value) => {
				settle?.(value);
				return true;
			},
			() => false,
		);
	// Every window gets the link, only the one that started the sign-in can open it
	const unlisten = await listen<string>('sign-in-link', ({ payload }) => void enterCode(codeFromLink(payload)));
	const current = { cancel: () => settle?.(undefined), enterCode };
	pending = current;
	browserSignInStore.set(true);
	try {
		await start(encoded);
		return await result;
	} finally {
		unlisten();
		if (pending === current) {
			pending = undefined;
			browserSignInStore.set(false);
		}
	}
}

function signInPage(key: string) {
	const url = new URL('/desktop-sign-in', studioWebsiteOrigin);
	url.searchParams.set('key', key);
	return url;
}

/** The request for a passkey ceremony, in the sign-in page's hash */
function passkeyInBrowser(request: object) {
	return signInInBrowser(async (key) => {
		const url = signInPage(key);
		url.hash = new URLSearchParams({ passkey: JSON.stringify(request) }).toString();
		if (STUDIO_NATIVE) {
			await openUrl(url.href);
		}
		return url;
	});
}

const canceled = { success: false, userError: { error: 'CEREMONY_ABORTED' } } as const;

let nativePasskeys: Promise<boolean> | undefined;

/** Whether passkeys run in the OS's sheet, ex. in the signed macOS app */
function supportsNativePasskeys() {
	nativePasskeys ??= invoke<boolean>('native_passkeys').catch(() => false);
	return nativePasskeys;
}

const nativeError = z.object({ kind: z.enum(['canceled', 'excluded', 'failed']), message: z.string().optional() });

/** Runs a native passkey ceremony, resolving with `undefined` if it's canceled */
async function runNative(request: object): Promise<unknown> {
	try {
		return await invoke('native_passkey', { request });
	} catch (cause) {
		const error = nativeError.safeParse(cause);
		if (error.success && error.data.kind === 'canceled') {
			return undefined;
		}
		if (error.success && error.data.kind === 'excluded') {
			// Like the browser, so the passkey UI explains it the same way
			throw new DOMException('This device already has a passkey for this account', 'InvalidStateError');
		}
		throw new Error(error.success ? error.data.message : String(cause), { cause });
	}
}

/** Runs passkey ceremonies in the OS's sheet, or in the browser for builds that can't */
export const desktopCeremonies = {
	isSupported: () => true,
	async register(options) {
		const result =
			STUDIO_NATIVE && (await supportsNativePasskeys())
				? { response: await runNative({ ceremony: 'register', options }) }
				: await passkeyInBrowser({ ceremony: 'register', options });
		const parsed = z.object({ response: registrationResponse }).safeParse(result);
		return parsed.success ? { success: true, response: parsed.data.response } : canceled;
	},
	async authenticate(options) {
		const result =
			STUDIO_NATIVE && (await supportsNativePasskeys())
				? { response: await runNative({ ceremony: 'authenticate', options }) }
				: await passkeyInBrowser({ ceremony: 'authenticate', options });
		const parsed = z.object({ response: authenticationResponse }).safeParse(result);
		return parsed.success ? { success: true, response: parsed.data.response } : canceled;
	},
} satisfies PasskeyCeremonies;

const oauthResult = z.union([z.object({ code: z.string() }), z.object({ error: z.string() })]);

export async function authorizeTeamInBrowser(
	start: (redirectTo: string) => Promise<{ redirect: string; proof: string }>,
) {
	let proof = '';
	const result = await signInInBrowser(async (key) => {
		const started = await start(signInPage(key).href);
		proof = started.proof;
		if (STUDIO_NATIVE) {
			await openUrl(started.redirect);
		}
		return new URL(started.redirect);
	});
	if (result === undefined) {
		return undefined;
	}
	const response = oauthResult.parse(result);
	if ('error' in response) {
		throw new Error('Team authorization failed');
	}
	return { proof, code: response.code };
}

/**
 * Convex Auth saves the flow here and navigates to the provider, which the app opens in the default browser instead.
 * The browser returns the code to the app, so it never signs in to Cloud itself.
 * Resolves with why it failed, `unavailable` if it couldn't start, or `undefined` once signed in or canceled.
 */
export async function signInWithOauthInBrowser(
	signIn: UseOauthSignInReturn['signIn'],
): Promise<OauthFlowError | 'unavailable' | undefined> {
	try {
		const result = await signInInBrowser(async (key) => {
			const started = await signIn({ redirectTo: signInPage(key).href });
			if (started.status === 'error') {
				throw started.userError.cause;
			}
			return started.redirect;
		});
		const parsed = oauthResult.safeParse(result);
		if (!parsed.success) {
			return undefined;
		}
		if ('error' in parsed.data) {
			return parsed.data.error === 'access_denied'
				? { error: 'ACCESS_DENIED' }
				: parsed.data.error === 'expired'
					? { error: 'EXPIRED' }
					: { error: 'OTHER_ERROR', cause: parsed.data.error };
		}
		const completed = await signIn({ code: parsed.data.code });
		return completed.status === 'error' ? completed.userError : undefined;
	} catch {
		return 'unavailable';
	}
}
