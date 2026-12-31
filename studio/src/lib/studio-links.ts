// Links to Studio's pages that people share, ex. dashboard links and links to runs and files in the team's storage
import type { RegisteredRouter } from '@tanstack/react-router';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { openCloudLink } from '@/cloud/cloud-link';
import { toastManager } from '@/components/toast';
import { toRouterLink } from '@/extensions/page-links';

declare global {
	interface Navigator {
		/** Only in Chromium browsers */
		readonly userAgentData?: { readonly mobile: boolean };
	}
}

/** The link to a page of Studio's site, ex. `/shared/<dashboard-id>`, for people to share */
export function studioLink(pathname: string): string {
	const origin = import.meta.env.DEV && !STUDIO_NATIVE ? location.origin : 'https://doglog.studio';
	return origin + pathname;
}

/** Copy the link to a page of Studio's site, ex. `/shared/<dashboard-id>`, toasting `copied` once it's copied */
export async function copyStudioLink(pathname: string, copied: string, failed: string): Promise<void> {
	const text = studioLink(pathname);
	try {
		if (STUDIO_NATIVE) {
			await invoke('plugin:clipboard-manager|write_text', { text });
		} else {
			await navigator.clipboard.writeText(text);
		}
		toastManager.add({ type: 'success', title: copied });
	} catch {
		toastManager.add({ type: 'error', title: failed });
	}
}

/** The link that opens a page in the desktop app, ex. `/shared/<dashboard-id>` */
export function desktopLink(pathname: string): string {
	return `doglog:/${pathname}`;
}

/**
 * Offer to open a link to a page in the desktop app, ex. `/shared/<dashboard-id>`. Desktop Chromium browsers ask right
 * away, since they do nothing when the app isn't installed. Other browsers show an error then, so they only ask when the
 * user picks it from a toast.
 */
export function openLinkInDesktop(pathname: string): void {
	const url = desktopLink(pathname);
	if (navigator.userAgentData) {
		if (!navigator.userAgentData.mobile) {
			location.assign(url);
		}
		return;
	}
	// iPadOS Safari reports itself as a Mac, but Macs have no touchscreen
	const mobile =
		/Android|iPhone|iPad/u.test(navigator.userAgent) ||
		(navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 0);
	if (mobile) {
		return;
	}
	toastManager.add({
		title: 'Open in the desktop app?',
		actionProps: { children: 'Open', onClick: () => location.assign(url) },
	});
}

/** Open the `doglog://` links the OS hands the desktop app */
export async function handleOpenedLinks(router: RegisteredRouter): Promise<void> {
	const openTakenLink = async () => {
		const page = await invoke<string | null>('take_opened_link');
		if (page !== null && page.startsWith('doglog://cloud')) {
			await openCloudLink(router, page);
		} else if (page !== null) {
			await router.navigate({ href: toRouterLink(page) });
		}
	};
	await listen('link-opened', () => void openTakenLink());
	// Links opened before the listener was added, ex. the one that launched the app
	await openTakenLink();
}
