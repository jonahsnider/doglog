import { cloudClient } from '@/cloud/deployment';
import type { Settings } from '@/settings';
import { api } from '../../cloud/convex/_generated/api.js';

export function watchRelease(
	channel: NonNullable<Settings['releaseChannel']> | 'web',
	onRelease: (version: string) => void,
) {
	const watch = cloudClient.watchQuery(api.releases.latest, { channel });
	const update = () => {
		let version;
		try {
			version = watch.localQueryResult();
		} catch {
			return;
		}
		if (version !== undefined && version !== null) {
			onRelease(version);
		}
	};
	const stop = watch.onUpdate(update);
	update();
	return stop;
}
