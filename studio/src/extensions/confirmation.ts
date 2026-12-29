import type { ReactNode } from 'react';
import { createAtom } from '@tanstack/store';
import { toastManager } from '@/components/toast';
import { unpackExtension, type ExtensionManifest } from './manifest';

export const trust = 'Extensions can read your logs and live data and send them over the internet.';
export type Confirmation = {
	title: string;
	description: ReactNode;
	label: string;
	destructive?: boolean;
	run: () => Promise<void>;
};

export async function attempt(action: () => Promise<void>) {
	try {
		await action();
	} catch (error) {
		toastManager.add({
			type: 'error',
			title: 'Extension error',
			description: error instanceof Error ? error.message : String(error),
		});
	}
}

type Install = { bytes: Uint8Array; manifest: ExtensionManifest };
export const queue = createAtom<(Confirmation | Install)[]>([]);

export function confirmExtension(request: Confirmation | Install) {
	queue.set((items) => [...items, request]);
}

export function offerInstall(read: () => Promise<Uint8Array | undefined>) {
	return attempt(async () => {
		const bytes = await read();
		if (bytes) {
			confirmExtension({ bytes, manifest: unpackExtension(bytes).manifest });
		}
	});
}

export function dismiss() {
	queue.set((items) => items.slice(1));
}
