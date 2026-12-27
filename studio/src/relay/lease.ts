import { relayVersion, type RelayRobot } from './state';

/** Give each available provider one attempt before retrying the least busy one. */
export function chooseProvider(providers: RelayRobot['providers'], failed: Set<string>) {
	const compatible = providers
		.filter((p) => p.version === relayVersion)
		.toSorted(
			(a, b) => Number(a.id.startsWith('systemcore:')) - Number(b.id.startsWith('systemcore:')) || a.load - b.load,
		);
	const next = compatible.find((p) => !failed.has(p.id));
	if (next) {
		return next;
	}
	failed.clear();
	return compatible[0];
}

/** Socket reconnects alone do not renew authorization. Only a fresh, authenticated heartbeat does. */
export function authorizationGrace(expire: () => void) {
	let generation = 0;
	let deadline: ReturnType<typeof setTimeout> | undefined;
	function clear() {
		clearTimeout(deadline);
		deadline = undefined;
	}
	return {
		lost() {
			generation++;
			deadline ??= setTimeout(() => {
				clear();
				expire();
			}, 30000);
		},
		heartbeat() {
			const started = generation;
			return () => {
				if (started !== generation) {
					return false;
				}
				clear();
				return true;
			};
		},
		clear,
	};
}
