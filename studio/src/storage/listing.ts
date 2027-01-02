// Lists the team's storage, to find changes made outside Studio and to tell which logs are uploaded, see the log-storage
// spec's find changes in storage. Each device keeps its last listing to use without reaching the storage.
import { iosCloud } from '@/embed/mode';
import { QueryClient, queryOptions, useQuery } from '@tanstack/react-query';
import { get, set } from 'idb-keyval';
import { type StorageFile, createStorage } from '@/storage/client';
import { type StorageConnection, reachableFromWeb } from '@/storage/connection';
import { isLogFileName } from '@/storage/format';
import { listingCache, teamStorageStore, useTeamStorage } from '@/storage/team-storage';

export interface Listing {
	files: StorageFile[];
	/** When the listing started, from `Date.now()` */
	at: number;
	/** Why the storage couldn't be listed just now, when this is the last listing */
	error?: string;
}

export function listingFailed(listing: { status: string; data: Listing | undefined } | undefined) {
	return listing?.status === 'error' || listing?.data?.error !== undefined;
}

export const queryClient = new QueryClient();

/** Where the storage is, without credentials, so replacing them doesn't forget the listing */
function locationKey(connection: StorageConnection): string {
	return connection.kind === 's3'
		? JSON.stringify(['s3', connection.endpoint, connection.bucket, connection.root])
		: JSON.stringify(['sftp', connection.host, connection.port, connection.username, connection.root]);
}

async function listStorage(connection: StorageConnection): Promise<Listing> {
	const key = locationKey(connection);
	const storage = createStorage(connection);
	const at = Date.now();
	let files: StorageFile[];
	try {
		files = await storage.list();
	} catch (error) {
		const last = await get<Listing>(`listing:${key}`, listingCache);
		if (last) {
			return { ...last, error: error instanceof Error ? error.message : String(error) };
		}
		throw error;
	}

	const listing: Listing = { files, at };
	await set(`listing:${key}`, listing, listingCache);
	return listing;
}

export function listingQuery(connection: StorageConnection) {
	return queryOptions({
		queryKey: ['storage-listing', locationKey(connection)],
		queryFn: () => listStorage(connection),
		// Storage on the local network works without internet
		networkMode: 'always',
		refetchOnWindowFocus: true,
		refetchOnMount: 'always',
		retry: false,
	});
}

/** List the storage again, ex. after uploading to it */
export function refreshListing(): void {
	void queryClient.invalidateQueries({ queryKey: ['storage-listing'] });
}

/** Whether this app can reach the team's storage, see the log-storage spec's storage the web app can't reach */
export const canReach = (connection: StorageConnection) => STUDIO_NATIVE || iosCloud || reachableFromWeb(connection);

/** Whether this app can reach the team's storage, to list its runs and upload to it */
export function useCanReachStorage(): boolean {
	const storage = useTeamStorage();
	return storage !== null && canReach(storage.connection);
}

/** The team's storage listing, `data` is `undefined` without storage or until it's listed */
export function useListing({ enabled = true } = {}) {
	const storage = useTeamStorage();
	return useQuery({
		...listingQuery(storage?.connection ?? placeholder),
		enabled: enabled && storage !== null && canReach(storage.connection),
	});
}

const placeholder: StorageConnection = { kind: 'sftp', host: '', port: 22, username: '', root: '' };

/** The logs in storage by file name, with the biggest copy's path and size when there are several */
export function storedLogs(listing: Listing | undefined): Map<string, { path: string; size: number }> {
	const logs = new Map<string, { path: string; size: number }>();
	for (const file of listing?.files ?? []) {
		const name = file.path.split('/').at(-1)!;
		if (isLogFileName(name.toLowerCase()) && file.size > (logs.get(name)?.size ?? -1)) {
			logs.set(name, { path: file.path, size: file.size });
		}
	}
	return logs;
}

/** The team's last storage listing on this device, without listing it again */
export function cachedListing(): Listing | undefined {
	const storage = teamStorageStore.get();
	return storage ? queryClient.getQueryData(listingQuery(storage.connection).queryKey) : undefined;
}
