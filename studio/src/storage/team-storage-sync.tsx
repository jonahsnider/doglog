import { useQuery } from 'convex/react';
import { useEffect } from 'react';
import { api } from '../../../cloud/convex/_generated/api.js';
import type { TeamCodec } from '@/cloud/team-secret';
import { decodeConnection } from '@/storage/connection';
import { clearTeamStorage, teamStorageStore } from '@/storage/team-storage';

/** Keeps the team's storage connection on this device up to date with Cloud's */
export function TeamStorageSync({ teamId, codec }: { teamId: string; codec: TeamCodec }) {
	const stored = useQuery(api.storage.get);

	useEffect(() => {
		if (stored === undefined) {
			return undefined;
		}
		if (stored === null) {
			clearTeamStorage();
			return undefined;
		}
		let active = true;
		const update = async () => {
			const connection = await decodeConnection(codec, stored);
			const local = teamStorageStore.get();
			if (active && (local?.teamId !== teamId || JSON.stringify(local.connection) !== JSON.stringify(connection))) {
				teamStorageStore.set({ teamId, connection });
			}
		};
		// A connection from before end-to-end encryption changed is picked up when the new one arrives
		update().catch(() => {});
		return () => {
			active = false;
		};
	}, [codec, stored, teamId]);

	return null;
}
