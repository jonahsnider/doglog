import { invoke } from '@tauri-apps/api/core';

// Send the validated files in a single binary IPC call. A JSON index on the first
// line records the name and byte length of each file in the remaining payload.
function encode(files: Record<string, Uint8Array>) {
	const entries = Object.entries(files);
	const index = new TextEncoder().encode(`${JSON.stringify(entries.map(([name, data]) => [name, data.byteLength]))}\n`);
	const payload = new Uint8Array(entries.reduce((total, [, data]) => total + data.byteLength, index.byteLength));
	payload.set(index);
	let offset = index.byteLength;
	for (const [, data] of entries) {
		payload.set(data, offset);
		offset += data.byteLength;
	}
	return payload;
}

const mounts = new WeakMap<Record<string, Uint8Array>, { url: Promise<string>; users: number }>();

export async function mountDesktopSite(files: Record<string, Uint8Array>, signal: AbortSignal) {
	let mount = mounts.get(files);
	if (!mount) {
		mount = { url: invoke<string>('mount_extension', encode(files)), users: 0 };
		mounts.set(files, mount);
	}
	mount.users++;
	const release = () => {
		if (--mount.users === 0) {
			mounts.delete(files);
			void mount.url.then((url) => invoke('unmount_extension', { url })).catch(() => {});
		}
	};
	signal.addEventListener('abort', release, { once: true });
	try {
		return await mount.url;
	} catch (error) {
		signal.removeEventListener('abort', release);
		if (!signal.aborted) {
			release();
		}
		throw error;
	}
}
