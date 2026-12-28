// The simulator controls' settings, kept on this device, see the simulator-controls spec
import { useSelector } from '@tanstack/react-store';
import * as z from 'zod';
import type { MenuEntry } from '@/components/app-context-menu';
import { createPersistedAtom } from '@/lib/persisted-store';
import { type KeyBindings, defaultBindings, keyControls } from '@/simulator/inputs';
import { modes } from '@/simulator/driver-station';
import { simulatorHost } from '@/robot-target';
import { websocketBase } from '@/simulator/target';
import { currentSeason } from '@/widgets/field/seasons';
import type { MatchTimings } from '@/widgets/field/seasons/season';

export const ports = [0, 1, 2, 3, 4, 5] as const;
export const stations = ['red1', 'red2', 'red3', 'blue1', 'blue2', 'blue3'] as const;
export type Station = (typeof stations)[number];

const bindingsSchema: z.ZodType<KeyBindings> = z.partialRecord(z.enum(keyControls), z.string());

const controllerSchema = z.discriminatedUnion('type', [
	z.object({ type: z.literal('keyboard'), port: z.number().int().min(0).max(5), bindings: bindingsSchema }),
	/** Matched to a connected gamepad by its name, including the USB port for native gamepads */
	z.object({ type: z.literal('gamepad'), port: z.number().int().min(0).max(5), name: z.string() }),
]);

export type AssignedController = z.infer<typeof controllerSchema>;

export const defaultKeyboard: AssignedController = { type: 'keyboard', port: 0, bindings: defaultBindings };

const timingSchema = z.number().min(0).max(600).nullable().catch(null);

const simulatorSettingsSchema = z.object({
	ntUrl: z.string().catch(''),
	halSimUrl: z.string().catch(''),
	controllers: z.array(controllerSchema).catch([defaultKeyboard]),
	mode: z.enum(modes[2026]).optional().catch(undefined),
	autonomousSelections: z.record(z.string(), z.string()).catch({}),
	station: z.enum(stations).catch('red1'),
	gameData: z.string().catch(''),
	/** Practice timings the user changed, `null` to follow the current season */
	practice: z.object({ auto: timingSchema, delay: timingSchema, teleop: timingSchema }).catch({
		auto: null,
		delay: null,
		teleop: null,
	}),
	/** The OpMode picked for each WPILib 2027 robot mode, by name since IDs can change when robot code does */
	opModes: z.record(z.string(), z.string()).catch({}),
	collapsed: z.boolean().catch(false),
	/** The robot project folder the desktop app last ran the simulation of, which Start simulator runs again */
	lastProject: z.string().nullable().catch(null),
});

export type SimulatorSettings = z.infer<typeof simulatorSettingsSchema>;

export const simulatorSettingsStore = createPersistedAtom(
	'simulator',
	simulatorSettingsSchema,
	simulatorSettingsSchema.parse({}),
);

export function simulatorTarget(): string | undefined {
	const { ntUrl } = simulatorSettingsStore.get();
	return ntUrl.trim() === '' ? simulatorHost : websocketBase(ntUrl);
}

export function useSimulatorSettings(): SimulatorSettings {
	return useSelector(simulatorSettingsStore);
}

export function updateSimulatorSettings(
	changes: Partial<SimulatorSettings> | ((settings: SimulatorSettings) => Partial<SimulatorSettings>),
): void {
	simulatorSettingsStore.set((settings) => ({
		...settings,
		...(typeof changes === 'function' ? changes(settings) : changes),
	}));
}

/** Timings when the current season has none */
const fallbackTimings: MatchTimings = { auto: 15, delay: 3, teleop: 135 };

/** The season's practice timings, used for each one the user hasn't changed */
const seasonTimings: MatchTimings = currentSeason.match ?? fallbackTimings;

export function practiceTimings({ practice }: SimulatorSettings): MatchTimings {
	return {
		auto: practice.auto ?? seasonTimings.auto,
		delay: practice.delay ?? seasonTimings.delay,
		teleop: practice.teleop ?? seasonTimings.teleop,
	};
}

/** The first port without a controller, `undefined` when every port has one */
export function freePort(controllers: readonly AssignedController[]): number | undefined {
	return ports.find((port) => !controllers.some((controller) => controller.port === port));
}

/** A new keyboard controller starts with no keys, except the first one, see the spec's keyboard controllers */
export function newKeyboard(port: number): AssignedController {
	return { type: 'keyboard', port, bindings: {} };
}

function updateControllers(change: (all: readonly AssignedController[]) => AssignedController[]): void {
	updateSimulatorSettings(({ controllers: all }) => ({ controllers: change(all) }));
}

/** Moves a controller to a port without one, or removes it, see the spec's assigned controllers */
export function controllerMenu(
	controller: AssignedController,
	controllers: readonly AssignedController[],
): MenuEntry[] {
	return [
		...ports
			.filter((port) => port === controller.port || !controllers.some((other) => other.port === port))
			.map((port) => ({
				label: `Port ${port}`,
				checked: port === controller.port,
				closeOnClick: true,
				onCheckedChange: (checked: boolean) => {
					if (checked) {
						updateControllers((all) =>
							all.map((other) => (other.port === controller.port ? { ...other, port } : other)),
						);
					}
				},
			})),
		'separator',
		{
			label: 'Remove',
			destructive: true,
			onSelect: () => updateControllers((all) => all.filter((other) => other.port !== controller.port)),
		},
	];
}
