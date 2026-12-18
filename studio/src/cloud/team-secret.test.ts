import { uint8ArrayToBase64 } from 'uint8array-extras';
import { expect, test, vi } from 'vite-plus/test';
import {
	clearTeamSecret,
	createTeamSecret,
	discardTeamSecret,
	resolveTeamAccess,
	saveTeamSecret,
	secretCheck,
	teamSecretStore,
} from './team-secret';

const teamId = 'team';
const secret = createTeamSecret();
const stored = { teamId, secret, epoch: 2 };

test('a window behind Cloud waits for the new key epoch when encryption starts or the key changes', async () => {
	const previous = uint8ArrayToBase64(await secretCheck(teamId, createTeamSecret()));
	expect(await resolveTeamAccess(teamId, 1, null, stored)).toBeUndefined();
	expect(await resolveTeamAccess(teamId, 1, previous, stored)).toBeUndefined();

	const current = uint8ArrayToBase64(await secretCheck(teamId, secret));
	expect(await resolveTeamAccess(teamId, 2, current, stored)).toMatchObject({
		codec: { encrypted: true, epoch: 2 },
		discardSecret: false,
	});
});

test('keys saved before Studio recorded the epoch still work', async () => {
	const current = uint8ArrayToBase64(await secretCheck(teamId, secret));
	expect(await resolveTeamAccess(teamId, 2, current, { teamId, secret })).toMatchObject({
		codec: { encrypted: true },
		discardSecret: false,
	});
});

test('newer team settings and a change of team still discard obsolete keys', async () => {
	const next = uint8ArrayToBase64(await secretCheck(teamId, createTeamSecret()));
	expect(await resolveTeamAccess(teamId, 3, next, stored)).toEqual({ codec: 'needs-secret', discardSecret: true });
	expect(await resolveTeamAccess(teamId, 3, null, stored)).toMatchObject({
		codec: { encrypted: false },
		discardSecret: true,
	});
	expect(await resolveTeamAccess('other', 0, null, stored)).toMatchObject({ discardSecret: true });
});

test('a delayed storage event cannot let an old window erase or overwrite a newer key', async () => {
	const key = 'doglog-studio:cloud-team-secret';
	// oxlint-disable-next-line landmines/no-test-doubles -- Node provides sessionStorage without needing a localStorage file.
	vi.stubGlobal('localStorage', sessionStorage);
	try {
		await saveTeamSecret(teamId, 2, secret);
		const old = teamSecretStore.get();
		const newer = JSON.stringify({ teamId, epoch: 3, secret: createTeamSecret() });
		// Another window saved a replacement, but this window still has the previous key in memory.
		localStorage.setItem(key, newer);
		await discardTeamSecret(old);
		expect(localStorage.getItem(key)).toBe(newer);
		await saveTeamSecret(teamId, 2, secret);
		expect(localStorage.getItem(key)).toBe(newer);

		localStorage.setItem(key, JSON.stringify(old));
		await discardTeamSecret(old);
		expect(teamSecretStore.get()).toBeNull();
		expect(localStorage.getItem(key)).toBe('null');
	} finally {
		teamSecretStore.set(null);
		sessionStorage.removeItem(key);
		vi.unstubAllGlobals();
	}
});

test('signing out cancels a save waiting for the shared key lock', async () => {
	let updates = 0;
	const subscription = teamSecretStore.subscribe(() => {
		updates++;
	});
	try {
		const pending = await navigator.locks.request('cloud-team-secret', () => [
			saveTeamSecret(teamId, 2, secret),
			clearTeamSecret(),
		]);
		await Promise.all(pending);
		expect(updates).toBe(0);
		expect(teamSecretStore.get()).toBeNull();
	} finally {
		subscription.unsubscribe();
	}
});
