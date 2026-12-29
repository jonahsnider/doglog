// oxlint-disable landmines/no-test-doubles -- Tests run without a DOM, so they provide the browser globals themselves
import { afterAll, beforeEach, expect, test, vi } from 'vite-plus/test';

const storage = new Map<string, string>();

vi.stubGlobal('localStorage', {
	getItem: (key: string) => storage.get(key) ?? null,
	setItem: (key: string, value: string) => storage.set(key, value),
});
// Warm the module outside hook and test timeouts, after stubbing the storage it reads on import
await import('./settings.ts');
await import('./cloud/session.ts');
await import('./theme/team-colors.ts');
await import('./data/robot-connection.tsx');

beforeEach(() => {
	vi.resetModules();
	storage.clear();
});

afterAll(() => {
	vi.unstubAllGlobals();
});

test('new settings keep the DogLog default', async () => {
	const { settingsStore } = await import('./settings.ts');
	expect(settingsStore.get()).toStrictEqual({
		theme: 'system',
		themePreset: null,
		themeColor: '#1c1816',
		frcColors: null,
		highContrast: false,
		visualizationPalette: 'default',
		reduceMotion: false,
		reduceTransparency: false,
		name: '',
		robotTarget: '',
		alwaysAllowRobotConnections: false,
		reduceLiveBandwidth: false,
		mediaControls: false,
		releaseChannel: null,
		timelineAlerts: true,
		timelineCompress: true,
		timelineShifts: true,
		naturalScrolling: true,
		units: {},
	});
});

test('custom colors survive preset changes and a reload', async () => {
	const { settingsStore, updateSettings } = await import('./settings.ts');
	updateSettings({ theme: 'dark', themePreset: 'custom', themeColor: '#123456' });
	for (const themePreset of ['doglog', 'match13', 'custom'] as const) {
		updateSettings({ themePreset });
		expect(settingsStore.get().themeColor).toBe('#123456');
	}
	updateSettings({ themePreset: 'froglog', visualizationPalette: 'tritan' });
	vi.resetModules();
	const reloaded = await import('./settings.ts');
	expect(reloaded.settingsStore.get()).toStrictEqual({
		theme: 'dark',
		themePreset: 'froglog',
		themeColor: '#123456',
		frcColors: null,
		highContrast: false,
		visualizationPalette: 'tritan',
		reduceMotion: false,
		reduceTransparency: false,
		name: '',
		robotTarget: '',
		alwaysAllowRobotConnections: false,
		reduceLiveBandwidth: false,
		mediaControls: false,
		releaseChannel: null,
		timelineAlerts: true,
		timelineCompress: true,
		timelineShifts: true,
		naturalScrolling: true,
		units: {},
	});
});

test('the selected release channel survives a reload', async () => {
	const { updateSettings } = await import('./settings.ts');
	updateSettings({ releaseChannel: 'nightly' });
	vi.resetModules();
	const { settingsStore } = await import('./settings.ts');
	expect(settingsStore.get().releaseChannel).toBe('nightly');
});

test('always allowing robot connections skips approval after reload', async () => {
	const { updateSettings } = await import('./settings.ts');
	updateSettings({ alwaysAllowRobotConnections: true });
	vi.resetModules();
	const { waitForRobotConnection } = await import('./data/robot-connection.tsx');
	await waitForRobotConnection();
	const reloaded = await import('./settings.ts');
	reloaded.updateSettings({ alwaysAllowRobotConnections: false });
	vi.resetModules();
	expect((await import('./settings.ts')).settingsStore.get().alwaysAllowRobotConnections).toBe(false);
});

test('joining Team 581 keeps DogLog and leaves the preset unset for a later team', async () => {
	const { settingsStore } = await import('./settings.ts');
	const { teamDefaultsStore } = await import('./cloud/session.ts');
	const { syncTeamColors } = await import('./theme/team-colors.ts');
	syncTeamColors();

	teamDefaultsStore.set({ teamNumber: 581 });
	const preset = settingsStore.get().themePreset;
	teamDefaultsStore.set(null);
	teamDefaultsStore.set({ teamNumber: 254 });
	teamDefaultsStore.set(null);

	expect(preset).toBeNull();
	expect(settingsStore.get().themePreset).toBe('frc-colors');
});
