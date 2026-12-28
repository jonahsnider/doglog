import { formatSize } from '@/sync/format';
import type { RelayStats } from './state';

/** How a device is connected through Relay, ex. `Direct, 1.2 MB/s, ~40 ms delay, 20 ms round trip` */
export function relayDetails(peer: RelayStats): string {
	return [
		peer.relayed === undefined ? undefined : peer.relayed ? 'Relayed' : 'Direct',
		peer.bytesPerSecond === undefined ? undefined : `${formatSize(peer.bytesPerSecond)}/s`,
		peer.delayMs === undefined ? undefined : `~${Math.round(peer.delayMs)} ms delay`,
		peer.rttMs === undefined ? undefined : `${Math.round(peer.rttMs)} ms round trip`,
	]
		.filter(Boolean)
		.join(', ');
}
