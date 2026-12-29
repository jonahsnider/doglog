import { readStorage } from '@/lib/persisted-store';
import { getEntryKind } from '@doglog/dashboards/data/entry-kind';
import { resolveBindings, type BindingSource } from '@doglog/dashboards/widgets/bindings';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { expect, test, vi } from 'vite-plus/test';
import { lastEntryType, rememberEntryTypes } from './entry-types';

function log(id: string, type: string): BindingSource {
	return {
		id,
		name: id,
		label: id,
		index: 0,
		labeled: false,
		entryNamed: (name) => ({ name, type, kind: getEntryKind(type), metadata: {} }),
	};
}

test('a field keeps pose choices without data and follows a new log when its type changes', async () => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Node provides sessionStorage without a localStorage file.
	vi.stubGlobal('localStorage', sessionStorage);
	try {
		const bindings = [
			{ id: 'a', name: '/Pose' },
			{ id: 'b', name: '/Target' },
		];
		const resolve = (sources: BindingSource[], lookup = lastEntryType) =>
			resolveBindings(widgetDefinitions.field, bindings, () => undefined, sources, [], lookup);
		const poses = [log('one', 'struct:Pose2d')];
		rememberEntryTypes(resolve(poses), poses);
		vi.resetModules();
		const restored = await import('./entry-types');
		const offline = resolve([], restored.lastEntryType);
		expect(offline.map((binding) => binding.role?.id)).toEqual(['robot', 'ghost']);
		expect(offline[0]?.entry).toBeUndefined();
		const changed = [log('two', 'string')];
		const incompatible = resolve(changed);
		expect(incompatible[0]?.roles).toEqual([]);
		rememberEntryTypes(incompatible, changed);
		expect(resolve([])[0]?.roles).toEqual([]);
	} finally {
		sessionStorage.removeItem('doglog-studio:bound-entry-types');
		vi.unstubAllGlobals();
	}
});

test('closing a pinned source leaves the remaining pose as the robot', () => {
	const bindings = [
		{ id: 'a', name: '/Pinned', pin: 'one' },
		{ id: 'b', name: '/Other' },
	];
	const resolve = (sources: BindingSource[]) =>
		resolveBindings(widgetDefinitions.field, bindings, () => undefined, sources, [], lastEntryType);
	const first = log('one', 'struct:Pose2d');
	const second = log('two', 'struct:Pose2d');
	rememberEntryTypes(resolve([first, second]), [first, second]);
	expect(resolve([second])[1]?.role?.id).toBe('robot');
	expect(resolve([])[0]?.role?.id).toBe('robot');
	expect(lastEntryType({ ...bindings[0]!, pin: 'two' })).toBeUndefined();
});

test('only the bundled mobile viewer can persist entry types in an embed', async ({ onTestFinished }) => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Node has no embed page.
	vi.stubGlobal('location', new URL('https://example.invalid/embed'));
	// oxlint-disable-next-line landmines/no-test-doubles -- Node provides sessionStorage without a localStorage file.
	vi.stubGlobal('localStorage', sessionStorage);
	onTestFinished(() => {
		sessionStorage.removeItem('doglog-studio:bound-entry-types');
		sessionStorage.removeItem('doglog-studio:other');
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.resetModules();
	});
	const binding = { id: 'pose', name: '/Pose' };
	const sources = [log('one', 'struct:Pose2d')];
	const bindings = resolveBindings(widgetDefinitions.field, [binding], () => undefined, sources);
	vi.stubEnv('VITE_DOGLOG_IOS_RENDERER', '1');
	vi.resetModules();
	const viewer = await import('./entry-types');
	viewer.rememberEntryTypes(bindings, sources);
	const { writeStorage } = await import('@/lib/persisted-store');
	writeStorage('other', true);
	expect(readStorage('other')).toBeUndefined();

	vi.stubEnv('VITE_DOGLOG_IOS_RENDERER', undefined);
	vi.resetModules();
	const publicEmbed = await import('./entry-types');
	expect(publicEmbed.lastEntryType(binding)).toBeUndefined();
	const changed = [log('two', 'struct:Translation2d')];
	publicEmbed.rememberEntryTypes(
		resolveBindings(widgetDefinitions.field, [binding], () => undefined, changed),
		changed,
	);

	vi.stubEnv('VITE_DOGLOG_IOS_RENDERER', '1');
	vi.resetModules();
	const restarted = await import('./entry-types');
	expect(restarted.lastEntryType(binding)?.type).toBe('struct:Pose2d');
});

function openTab() {
	vi.resetModules();
	return import('./entry-types');
}

test('tabs preserve offline field choices across delayed events and overlapping writes', async ({ onTestFinished }) => {
	const window = new EventTarget();
	// oxlint-disable-next-line landmines/no-test-doubles -- Dispatch browser storage events in Node.
	vi.stubGlobal('window', window);
	// oxlint-disable-next-line landmines/no-test-doubles -- Both tabs share storage.
	vi.stubGlobal('localStorage', sessionStorage);
	const key = 'doglog-studio:bound-entry-types';
	onTestFinished(() => {
		sessionStorage.removeItem(key);
		vi.unstubAllGlobals();
		vi.resetModules();
	});
	const a = await openTab();
	const b = await openTab();
	const pose = { id: 'a', name: '/Pose' };
	const target = { id: 'b', name: '/Target' };
	const field = widgetDefinitions.field;
	const sources = [log('one', 'struct:Pose2d')];
	a.rememberEntryTypes(
		resolveBindings(field, [pose], () => undefined, sources),
		sources,
	);
	const poseOnly = sessionStorage.getItem(key)!;
	b.rememberEntryTypes(
		resolveBindings(field, [target], () => undefined, sources),
		sources,
	);

	const reload = await openTab();
	const offline = (lookup: typeof lastEntryType) =>
		resolveBindings(field, [pose, target], () => undefined, [], [], lookup).map((binding) => binding.role?.id);
	expect(offline(reload.lastEntryType)).toEqual(['robot', 'ghost']);
	window.dispatchEvent(Object.assign(new Event('storage'), { key }));
	expect(offline(a.lastEntryType)).toEqual(['robot', 'ghost']);

	// An overlapping write based on the original cache can still land after B saves.
	sessionStorage.setItem(key, poseOnly);
	window.dispatchEvent(Object.assign(new Event('storage'), { key }));
	expect(offline((await openTab()).lastEntryType)).toEqual(['robot', 'ghost']);

	const changed = [log('two', 'string')];
	b.rememberEntryTypes(
		resolveBindings(field, [pose], () => undefined, changed),
		changed,
	);
	window.dispatchEvent(Object.assign(new Event('storage'), { key }));
	expect(offline(a.lastEntryType)).toEqual([undefined, 'robot']);
});

test('failed writes keep earlier observations in memory', async ({ onTestFinished }) => {
	// oxlint-disable-next-line landmines/no-test-doubles -- Storage remains readable when quota is exhausted.
	vi.stubGlobal('localStorage', {
		getItem: () => '[]',
		setItem: () => {
			throw new DOMException('Full', 'QuotaExceededError');
		},
	});
	onTestFinished(() => {
		vi.unstubAllGlobals();
		vi.resetModules();
	});
	const tab = await openTab();
	const sources = [log('one', 'struct:Pose2d')];
	for (const name of ['/Pose', '/Target']) {
		const bindings = resolveBindings(widgetDefinitions.field, [{ id: name, name }], () => undefined, sources);
		tab.rememberEntryTypes(bindings, sources);
	}
	expect(tab.lastEntryType({ id: 'a', name: '/Pose' })?.type).toBe('struct:Pose2d');
});
