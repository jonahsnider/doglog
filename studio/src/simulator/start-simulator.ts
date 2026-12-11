// Runs a robot project's simulation from the desktop app and connects to it, see the simulator-controls spec's start the
// simulator
import { createAtom } from '@tanstack/store';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import PlayIcon from 'lucide-react/icons/play';
import { openCommandPaletteAt } from '@/commands/command-palette-handle';
import type { PaletteItem } from '@/commands/palette-items';
import { toastManager } from '@/components/toast';
import { connect } from '@/data/source';
import { simulatorSettingsStore, updateSimulatorSettings } from '@/simulator/settings';
import { addRobotProject, folderName, getRobotProjects, watchRobotProjects } from '@/three/robot-projects';

/** A project folder the simulator can run */
export type SimulatorProject = { readonly path: string; readonly name: string };

/** The folder of the project whose simulation Studio is running, from any window */
export const runningSimulatorStore = createAtom<string | undefined>(undefined);

/** A project whose `build.gradle` starting the simulator changes, until the user agrees or cancels */
export const gradleChangesStore = createAtom<{ project: SimulatorProject; changes: readonly string[] } | undefined>(
	undefined,
);

/** Whether this window started the running simulation, so only it says when the simulation stops on its own */
let startedHere = false;

/** The added projects' folders, desktop only since it runs them by path */
export function simulatorProjects(): SimulatorProject[] {
	const paths = new Set(getRobotProjects().flatMap((project) => (project.path === undefined ? [] : [project.path])));
	return [...paths].map((path) => ({ path, name: folderName({ path }) }));
}

/** The project Start simulator runs without asking: the last one started, or the only one */
function defaultSimulatorProject(): SimulatorProject | undefined {
	const projects = simulatorProjects();
	return (
		projects.find((project) => project.path === simulatorSettingsStore.get().lastProject) ??
		(projects.length === 1 ? projects[0] : undefined)
	);
}

function showError(error: unknown): void {
	toastManager.add({ type: 'error', title: "Couldn't start the simulator", description: String(error) });
}

/** Runs the project's simulation, its `build.gradle` already set up or agreed to, and connects the live session to it */
export async function launchSimulator(project: SimulatorProject): Promise<void> {
	gradleChangesStore.set(undefined);
	if (!STUDIO_DESKTOP) {
		return;
	}
	try {
		await invoke('start_simulator', { path: project.path });
	} catch (error) {
		showError(error);
		return;
	}
	startedHere = true;
	updateSimulatorSettings({ lastProject: project.path });
	// Waits for the simulation, which Gradle builds first
	void connect(undefined);
}

/** Starts the project's simulation, asking first when its `build.gradle` needs changes */
export async function startSimulator(project: SimulatorProject): Promise<void> {
	if (!STUDIO_DESKTOP) {
		return;
	}
	let changes: string[];
	try {
		changes = await invoke<string[]>('simulator_gradle_changes', { path: project.path });
	} catch (error) {
		showError(error);
		return;
	}
	if (changes.length > 0) {
		gradleChangesStore.set({ project, changes });
	} else {
		await launchSimulator(project);
	}
}

/** The palette's choice of project to simulate, the last one started first */
export function simulatorProjectItems(): PaletteItem[] {
	const last = simulatorSettingsStore.get().lastProject;
	return simulatorProjects()
		.toSorted((a, b) => Number(b.path === last) - Number(a.path === last))
		.map((project) => ({
			id: `simulator:${project.path}`,
			label: project.name,
			icon: PlayIcon,
			kind: 'Command',
			keywords: [project.path],
			run: () => void startSimulator(project),
		}));
}

/**
 * Start simulator: runs the default project, or asks which one in the command palette. Without any, it adds one first,
 * offering a starter config for robot code without one, see the widget-robot spec's starter robot config.
 */
export function runStartSimulator(): void {
	const project = defaultSimulatorProject();
	if (simulatorProjects().length === 0) {
		void addRobotProject((path) => {
			if (path !== undefined) {
				void startSimulator({ path, name: folderName({ path }) });
			}
		});
	} else if (project === undefined) {
		openCommandPaletteAt({ label: 'Start simulator', items: simulatorProjectItems });
	} else {
		void startSimulator(project);
	}
}

export function stopSimulator(): void {
	if (STUDIO_DESKTOP) {
		void invoke('stop_simulator');
	}
}

type Exited = { path: string; stopped: boolean; success: boolean; output: string[] };

/** Follows the simulation Studio runs, which any window can start or stop */
export async function watchSimulator(): Promise<void> {
	if (!STUDIO_DESKTOP) {
		return;
	}
	watchRobotProjects();
	await listen<string>('simulator-started', ({ payload }) => runningSimulatorStore.set(payload));
	await listen<Exited>('simulator-exited', ({ payload }) => {
		runningSimulatorStore.set(undefined);
		const show = startedHere && !payload.stopped;
		startedHere = false;
		if (show) {
			toastManager.add({
				...(payload.success ? {} : { type: 'error' as const }),
				title: 'The simulator stopped',
				description: payload.output.join('\n'),
			});
		}
	});
	runningSimulatorStore.set((await invoke<string | null>('simulator_running')) ?? undefined);
}
