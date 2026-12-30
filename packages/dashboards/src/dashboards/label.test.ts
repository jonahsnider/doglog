import { expect, test } from 'vite-plus/test';
import { createWidget } from '../widgets/bindings.ts';
import { mainWidgetType, suggestDashboardName, suggestWidgetName } from './label.ts';
import { getWidgetDefinition } from '../widgets/definitions.ts';
import { createPane, type PaneNode, resizeSplit, splitPane, type Widget } from '../panes/layout.ts';
import { setRobotPartsSource } from '../three/robot-parts.ts';

function layoutOf(...widgets: Widget[]): PaneNode {
	let layout: PaneNode = { ...createPane(), widget: widgets[0] };
	for (const widget of widgets.slice(1)) {
		layout = splitPane(layout, layout.id, 'row', { ...createPane(), widget });
	}
	return layout;
}

function table(...entryNames: string[]): Widget {
	return createWidget(getWidgetDefinition('table')!, entryNames);
}

test('names a dashboard after the groups of its entries, most entries first', () => {
	const layout = layoutOf(
		table('/Robot/Intake/Speed'),
		table('/Robot/Localization/Pose', '/Robot/Localization/Heading'),
	);
	expect(suggestDashboardName(layout)).toBe('Localization & Intake');
	expect(suggestDashboardName(layoutOf(table('/Robot/Arm/Angle'), table('/Robot/Intake/Speed')))).toBe('Arm & Intake');
});

test('skips segments that group entries', () => {
	expect(suggestDashboardName(layoutOf(table('/RealOutputs/Arm/Angle')))).toBe('Arm');
	expect(suggestDashboardName(layoutOf(table('/AdvantageKit/RealOutputs/Arm/Angle')))).toBe('Arm');
	expect(suggestDashboardName(layoutOf(table('/NT:/AdvantageKit/RealOutputs/Arm/Angle')))).toBe('Arm');
	expect(suggestDashboardName(layoutOf(table('/NT:/limelight-right/tx')))).toBe('Limelight right');
	expect(suggestDashboardName(layoutOf(table('/Robot/Tunable/Shooter/kP', '/Robot/Shooter/Velocity')))).toBe('Shooter');
});

test('names Telemetry entries after their subsystems, live and recorded', () => {
	const widget = table('/Telemetry/Arm/Angle', '/NT:/Telemetry/Drive/Speed', '/TelemetryDebug/Voltage');
	expect(suggestDashboardName(layoutOf(widget))).toBe('Arm, Drive, & Telemetry debug');
	expect(suggestWidgetName(widget)).toBe('Arm, Drive, & Telemetry debug');
});

test('writes topics in sentence case, keeping acronyms', () => {
	expect(suggestDashboardName(layoutOf(table('/Robot/HopperManager/State')))).toBe('Hopper manager');
	expect(suggestDashboardName(layoutOf(table('/Robot/shooter_hood/Angle')))).toBe('Shooter hood');
	expect(suggestDashboardName(layoutOf(table('/Robot/Swerve Module/Speed')))).toBe('Swerve module');
	expect(suggestDashboardName(layoutOf(table('/Robot/systemStats/Voltage')))).toBe('System stats');
	expect(suggestDashboardName(layoutOf(table('/NT:/FMSInfo/IsRedAlliance')))).toBe('FMS info');
	expect(suggestDashboardName(layoutOf(table('/AdvantageKit/DriverStation/Enabled')))).toBe('Driver Station');
	expect(suggestDashboardName(layoutOf(table('/DS:enabled', '/DS:autonomous')))).toBe('Driver Station');
});

test('keeps the spelling of known names', () => {
	expect(suggestDashboardName(layoutOf(table('/Robot/CANcoder/Position')))).toBe('CANcoder');
	expect(suggestDashboardName(layoutOf(table('/Robot/TopLeds/Color')))).toBe('Top LEDs');
	expect(suggestDashboardName(layoutOf(table('/NT:/photonvision/front/hasTarget')))).toBe('PhotonVision');
	expect(suggestDashboardName(layoutOf(table('/Robot/navX/Yaw')))).toBe('navX');
	expect(suggestDashboardName(layoutOf(table('/Robot/SystemCore/Temperature')))).toBe('Systemcore');
	expect(suggestDashboardName(layoutOf(table('/Robot/Candles/Color')))).toBe('Candles');
});

test('combines topics that only differ in case', () => {
	expect(suggestDashboardName(layoutOf(table('/Robot/Debug/Speed', '/Robot/DEBUG/Zone')))).toBe('Debug');
});

test('lists three groups, then counts the rest', () => {
	expect(suggestDashboardName(layoutOf(table('/A/x', '/B/x', '/C/x')))).toBe('A, B, & C');
	expect(suggestDashboardName(layoutOf(table('/A/x', '/B/x', '/B/y', '/C/x', '/D/x', '/D/y')))).toBe('B, D, & 2 more');
});

test('capitalizes top level entries', () => {
	expect(suggestDashboardName(layoutOf(table('/console')))).toBe('Console');
	expect(suggestDashboardName(layoutOf(table('/messages', '/Robot/Arm/Angle')))).toBe('Messages & Arm');
});

test("names widgets with no entries or only their type's default entries after their type", () => {
	const console = createWidget(getWidgetDefinition('console')!, ['/messages', '/console']);
	expect(suggestDashboardName(layoutOf(console, table()))).toBe('Console & Table');
});

test("names a widget's entries, leaving out ones only showing their type's default entries", () => {
	expect(suggestWidgetName(table('/Robot/Drive/Speed', '/Robot/Elevator/Height', '/Robot/Drive/Pose'))).toBe(
		'Drive & Elevator',
	);
	expect(suggestWidgetName(createWidget(getWidgetDefinition('console')!, ['/console', '/messages']))).toBeUndefined();
	expect(suggestWidgetName(createWidget(getWidgetDefinition('console')!, ['/console']))).toBe('Console');
	expect(suggestWidgetName(table())).toBeUndefined();
});

function field(...bindings: { name: string; role?: string; ghost?: true }[]): Widget {
	return {
		type: 'field',
		config: { bindings: bindings.map(({ name, role, ghost }, index) => ({ id: `${index}`, name, role, ghost })) },
	};
}

function robot(name?: string): Widget {
	const bindings = [{ id: '0', name: '/T/ComponentPoses' }];
	return { type: 'robot', config: { bindings, ...(name !== undefined && { options: { robot: name } }) } };
}

test('names a field that only shows a robot after its type', () => {
	const poses = field({ name: '/T/Drive/Pose' }, { name: '/T/ComponentPoses' });
	expect(suggestDashboardName(layoutOf(poses))).toBe('Field');
	expect(suggestWidgetName(poses)).toBeUndefined();
	expect(suggestDashboardName(layoutOf(poses, table('/Robot/Shooter/Speed')))).toBe('Field & Shooter');
	for (const name of ['/Robot/Arm/Mechanism', '/Robot/Superstructure/Mechanism2d', '/SmartDashboard/Mech2d']) {
		expect(suggestDashboardName(layoutOf(field({ name: '/Robot/Drive/Pose' }, { name })))).toBe('Field');
	}
	const picked = field({ name: '/Odometry/Robot', role: 'robot' }, { name: '/Arm/Mechanism', role: 'side' });
	expect(suggestDashboardName(layoutOf(picked))).toBe('Field');
});

test('names a field after what it shows besides its robot', () => {
	const pose = { name: '/Robot/Localization/EstimatedPose' };
	const path = { name: '/Robot/Autos/PlannedPath' };
	const target = { name: '/Robot/Autos/TargetPose' };
	expect(suggestDashboardName(layoutOf(field(pose, path, target)))).toBe('Autos');
	// The picked robot is the robot, even after another pose
	expect(suggestDashboardName(layoutOf(field(target, { ...pose, role: 'robot' })))).toBe('Autos');
	// Ghosts aren't the robot
	expect(suggestDashboardName(layoutOf(field({ ...target, ghost: true }, pose)))).toBe('Autos');
	expect(suggestDashboardName(layoutOf(field({ ...target, role: 'ghost' }, pose)))).toBe('Autos');
	// A role the user picked says more than the entry's name
	expect(suggestDashboardName(layoutOf(field({ name: '/Vision/Components', role: 'points' })))).toBe('Vision');
});

test("leaves parts listed from a field robot's config out of its name", () => {
	setRobotPartsSource(() => ({ 'Comp Bot': [{ name: 'Arm', entry: '/Robot/Arm/Angle' }] }));
	try {
		const widget: Widget = {
			type: 'field',
			config: { bindings: [{ id: '0', name: '/Drive/Pose' }], options: { robot: 'Comp Bot' } },
		};
		expect(suggestDashboardName(layoutOf(widget))).toBe('Field');
	} finally {
		setRobotPartsSource(() => ({}));
	}
});

test('names a robot widget after its robot, as written', () => {
	expect(suggestDashboardName(layoutOf(robot('Comp Bot')))).toBe('Comp Bot');
	expect(suggestDashboardName(layoutOf(robot('Comp Bot'), robot('Practice Bot')))).toBe('Comp Bot & Practice Bot');
	expect(suggestDashboardName(layoutOf(robot()))).toBe('Robot');
	expect(suggestDashboardName(layoutOf(robot('swerve-drivebase')))).toBe('Robot');
});

test('names an empty dashboard', () => {
	expect(suggestDashboardName(createPane())).toBe('Empty dashboard');
});

test('picks the widget type in the biggest pane, the first one on ties', () => {
	const console = { type: 'console', config: {} };
	const layout = layoutOf(console, table());
	expect(mainWidgetType(layout)?.id).toBe('console');
	expect(mainWidgetType(resizeSplit(layout, layout.id, [0.3, 0.7]))?.id).toBe('table');
	expect(mainWidgetType(createPane())).toBeUndefined();
});

test('names an extension widget without entries even when its extension is unavailable', () => {
	const widget = createWidget({ id: 'org.team581.rebuilt/shooter-speed' });
	expect(suggestDashboardName(layoutOf(widget))).toBe('Shooter speed');
});
