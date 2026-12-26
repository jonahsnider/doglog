import { expect, test } from 'vite-plus/test';
import { createPane, findPane, type PaneNode } from '../panes/layout.ts';
import { type RobotParts, setRobotPartsSource } from '../three/robot-parts.ts';
import { removeBinding, restoreBinding, setBoundEntries, toggleBindingHidden, widgetBindings } from './bindings.ts';
import { setWidgetOption } from './options.ts';

let robotParts: RobotParts = {};
setRobotPartsSource(() => robotParts);

test("robot widgets list their robot's part entries, saving only what the user changes", () => {
	robotParts = {
		'581 2026': [
			{ name: 'Intake', entry: '/Robot/Intake/Pose' },
			{ name: 'Arm', entry: '/Robot/Arm/Pose' },
			{ name: 'Hood' },
		],
		'581 2026 Practice': [{ name: 'Intake', entry: '/Robot/Intake/Pose' }],
	};
	const own = { id: 'own', name: '/Robot/Components' };
	const pane = {
		...createPane(),
		widget: { type: 'robot', config: { bindings: [own], options: { robot: '581 2026' } } },
	};
	const shown = (layout: PaneNode) =>
		widgetBindings(findPane(layout, pane.id)?.widget).map(({ id, hidden }) => ({ id, hidden }));
	const saved = (layout: PaneNode) => findPane(layout, pane.id)?.widget?.config;
	const intake = { id: 'part:Intake', hidden: undefined };
	const arm = { id: 'part:Arm', hidden: undefined };

	expect(shown(pane)).toEqual([{ id: 'own', hidden: undefined }, intake, arm]);
	const hidden = toggleBindingHidden(pane, pane.id, 'part:Arm');
	expect(shown(hidden)).toEqual([{ id: 'own', hidden: undefined }, intake, { id: 'part:Arm', hidden: true }]);
	expect(saved(toggleBindingHidden(hidden, pane.id, 'part:Arm'))).toMatchObject({ bindings: [own] });

	const removed = removeBinding(hidden, pane.id, 'part:Intake');
	expect(shown(removed).map(({ id }) => id)).toEqual(['own', 'part:Arm']);
	expect(saved(removed)).toMatchObject({ removed: ['part:Intake'] });
	const listed = widgetBindings(pane.widget);
	const restored = restoreBinding(removed, pane.id, listed[1]!, listed);
	expect(shown(restored).map(({ id }) => id)).toEqual(['own', 'part:Intake', 'part:Arm']);
	expect(saved(restored)).not.toHaveProperty('removed');

	// The practice robot's bindings replace the competition robot's, except the one the user changed
	const practice = setWidgetOption(hidden, pane.id, 'robot', '581 2026 Practice');
	expect(shown(practice).map(({ id }) => id)).toEqual(['own', 'part:Arm', 'part:Intake']);
	robotParts = {};
});

test("field robots list their robot's part entries from their own source, and ghosts don't", () => {
	robotParts = { '581 2026': [{ name: 'Intake', entry: '/Robot/Intake/Pose' }] };
	const bindings = [
		{ id: 'robot', name: '/Drive/Pose' },
		{ id: 'ghost', name: '/Drive/Setpoint', role: 'ghost' },
		{ id: 'q18', name: '/Drive/Pose', pin: 'qual18.wpilog' },
		{ id: 'opponent', name: '/Opponent/Pose', robot: 'swerve-drivebase' },
	];
	const pane = { ...createPane(), widget: { type: 'field', config: { bindings, options: { robot: '581 2026' } } } };
	const listed = (layout: PaneNode) =>
		widgetBindings(findPane(layout, pane.id)?.widget).filter(({ id }) => id.includes(':part:'));

	expect(listed(pane)).toEqual([
		{ id: 'robot:part:Intake', name: '/Robot/Intake/Pose', role: 'part:Intake', sources: ['robot'] },
		{ id: 'q18:part:Intake', name: '/Robot/Intake/Pose', role: 'part:Intake', sources: ['q18'], pin: 'qual18.wpilog' },
	]);
	// A robot's parts are removed with it, without being saved
	const removed = removeBinding(pane, pane.id, 'robot');
	expect(listed(removed).map(({ id }) => id)).toEqual(['q18:part:Intake']);
	expect(findPane(removed, pane.id)?.widget?.config).toEqual({
		bindings: bindings.slice(1),
		options: { robot: '581 2026' },
	});
	robotParts = {};
});

test('unchecking a field robot removes its parts without rebinding them as standalone entries', () => {
	robotParts = { '581 2026': [{ name: 'Arm', entry: '/Arm' }] };
	const pane = {
		...createPane(),
		widget: { type: 'field', config: { bindings: [{ id: 'robot', name: '/Pose' }], options: { robot: '581 2026' } } },
	};
	expect(widgetBindings(pane.widget).map(({ name }) => name)).toEqual(['/Pose', '/Arm']);
	const updated = setBoundEntries(pane, pane.id, ['/Arm']);
	expect(widgetBindings(findPane(updated, pane.id)?.widget).map(({ name }) => name)).toEqual([]);
	robotParts = {};
});
