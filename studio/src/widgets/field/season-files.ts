// Past seasons' fields, downloaded when a field widget shows them and kept on the device until they go unused for 30
// days, see the widget-field spec's past seasons offline. The current season is bundled, so it's used as is.
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { lookup } from 'mrmime';
import { type ExtensionFiles, readModel } from '@/extensions/files';
import { createStore, delMany, entries, get, set } from 'idb-keyval';
import { queryClient } from '@/storage/listing';
import { currentSeason, type FieldSeason } from '@/widgets/field/seasons';

/** Files by URL, which have their content's hash, so a rebuilt file is a new one and the old one ages out */
const store = createStore('doglog-field-seasons', 'files');
const keptFor = 30 * 24 * 60 * 60 * 1000;

/**
 * Kept as bytes, not a `Blob`: WebKit deletes the file behind a `Blob` read from IndexedDB when it's written back to
 * its record, which keeping it for another 30 days does, and then it can't be read
 */
type Kept = { readonly bytes: ArrayBuffer; readonly lastUsed: number };

/** An object URL for a past season's file, from the device, or downloaded and kept */
async function loadFile(url: string): Promise<string> {
	const kept = await get<Kept>(url, store).catch(() => undefined);
	let bytes = kept?.bytes;
	if (!bytes) {
		const response = await fetch(url);
		if (!response.ok) {
			throw new Error(`Couldn't download ${url}: ${response.status}`);
		}
		bytes = await response.arrayBuffer();
	}
	// Kept for another 30 days, failing to keep it only means downloading it again
	await set(url, { bytes, lastUsed: Date.now() } satisfies Kept, store).catch(() => undefined);
	// Browsers only draw an SVG from a URL that says it's one
	// react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- Kept for the session, the query caches one URL per file for every widget
	return URL.createObjectURL(new Blob([bytes], { type: url.endsWith('.svg') ? 'image/svg+xml' : '' }));
}

/** Development servers can answer a wrong path with a page, which would leave the field blank without saying why */
function checkImage(url: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.addEventListener('load', () => resolve());
		image.addEventListener('error', () => reject(new Error('Expected an image.')));
		image.src = url;
	});
}

/** An object URL for a file of an extension's field */
async function loadExtensionFile(files: ExtensionFiles, path: string): Promise<string> {
	try {
		const isModel = path.toLowerCase().endsWith('.glb');
		const bytes = await (isModel ? readModel(files, path) : files.read(path));
		// react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- Kept for the session, the query caches one URL per file for every widget
		const url = URL.createObjectURL(new Blob([bytes.slice()], { type: lookup(path) ?? '' }));
		// Widgets only show what can be drawn, and say when something can't
		if (isModel) {
			const { gltfLoader } = await import('@/three/gltf-loader');
			await gltfLoader.parseAsync(bytes.slice().buffer, '');
		} else {
			await checkImage(url);
		}
		return url;
	} catch (error) {
		files.report(path, error);
		throw error;
	}
}

function fileQuery(url: string, files?: ExtensionFiles) {
	return {
		queryKey: ['field-season-file', files?.revision, url],
		queryFn: () => (files ? loadExtensionFile(files, url) : loadFile(url)),
		staleTime: Infinity,
		gcTime: Infinity,
		retry: false,
		// Kept files load offline, and missing ones fail there instead of waiting, then load once back online. The
		// `always` network mode doesn't refetch on reconnect unless it's asked to.
		networkMode: 'always',
		refetchOnReconnect: true,
	} as const;
}

// The standalone app reads every season directly from its bundle, and an extension's frame has to ask Studio for each file
function bundled(season: FieldSeason): boolean {
	if (season.files || import.meta.env.VITE_DOGLOG_WIDGETS === '1') {
		return false;
	}
	return season === currentSeason || import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1';
}

export type SeasonFile = { readonly url: string | undefined; readonly failed: boolean };

/** A season's file, `failed` when it couldn't be downloaded, ex. offline before the season was ever shown */
export function useSeasonFile(season: FieldSeason, kind: 'model' | 'image' | 'gamePieces'): SeasonFile {
	const url = season[kind];
	const past = url !== undefined && !bundled(season);
	const { data, isError } = useQuery({ ...fileQuery(url ?? '', season.files), enabled: past });
	return past ? { url: data, failed: isError } : { url, failed: false };
}

/** SVG image load events can be missed. Check the URL once for the field and its minimap. */
function useFieldImage(season: FieldSeason, kind: 'image' | 'gamePieces', shown: boolean) {
	const { url, failed } = useSeasonFile(season, kind);
	const [loaded, setLoaded] = useState<string>();
	useEffect(() => {
		if (!STUDIO_DESKTOP || !shown || url === undefined) {
			return undefined;
		}
		let cancelled = false;
		const load = async () => {
			await checkImage(url).catch(() => undefined);
			if (!cancelled) {
				setLoaded(url);
			}
		};
		void load();
		return () => {
			cancelled = true;
		};
	}, [shown, url]);
	const pending =
		STUDIO_DESKTOP && shown && season[kind] !== undefined && !failed && (url === undefined || loaded !== url);
	return { url, failed, pending };
}

export function useFieldImages(season: FieldSeason, showPieces: boolean) {
	const image = useFieldImage(season, 'image', true);
	const pieces = useFieldImage(season, 'gamePieces', showPieces && !image.failed);
	return { image, gamePieces: showPieces ? pieces.url : undefined, pending: image.pending || pieces.pending };
}

/** A URL of a season's model to fetch, ex. from a worker, downloading and keeping a past season's */
export function seasonModelUrl(season: FieldSeason): Promise<string | undefined> {
	return season.model === undefined || bundled(season)
		? Promise.resolve(season.model)
		: queryClient.query(fileQuery(season.model, season.files));
}

/** Starts downloading a past season's model, so switching to 3D doesn't wait for it */
export function prefetchSeasonModel(season: FieldSeason): void {
	if (season.model !== undefined && !bundled(season)) {
		queryClient.query(fileQuery(season.model, season.files)).catch(() => undefined);
	}
}

/** Removes the files no field widget has shown in 30 days */
export async function removeUnusedSeasons(): Promise<void> {
	const now = Date.now();
	const unused = (await entries<string, Kept>(store)).filter(([, { lastUsed }]) => now - lastUsed > keptFor);
	await delMany(
		unused.map(([url]) => url),
		store,
	);
}
