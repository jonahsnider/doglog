// Runs a robot project's simulation from the desktop app and connects to it, see the simulator-controls spec's start the
// simulator
import { Code } from '@astryxdesign/core/Code';
import { createAtom } from '@tanstack/store';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import PlayIcon from 'lucide-react/icons/play';
import { openCommandPaletteAt } from '@/commands/command-palette-handle';
import type { PaletteItem } from '@/commands/palette-items';
import { toastManager } from '@/components/toast';
import { sourcesStore, sourceState, subscribeSource } from '@/data/source-store';
import { confirmSimulatorSwitch, connectLocalSimulator, watchSession } from './watch-session';
import { projectLabels, sessionHost, simulatorSessions, sessionName } from './session';
import { simulatorHost } from '@/robot-target';
import { isRemoteSimulator } from '@/simulator/target';
import { simulatorSettingsStore, updateSimulatorSettings } from '@/simulator/settings';
import { addRobotProject, folderName, getRobotProjects, watchRobotProjects } from '@/three/robot-projects';

/** A project folder the simulator can run */
export type SimulatorProject = { readonly path: string; readonly name: string };

/** The folder of the project whose simulation Studio is running, from any window */
export const runningSimulatorStore = createAtom<string | undefined>(undefined);

// Disconnecting doesn't end a local build, but Stop and Restart must never target it from another simulator's controls.
export const stoppableSimulatorStore = createAtom(() => {
	const { live } = sourcesStore.get();
	if (
		live &&
		live.status !== 'disconnected' &&
		(sessionName(live.host) !== undefined || isRemoteSimulator(live.host))
	) {
		return undefined;
	}
	return runningSimulatorStore.get();
});

/** A project whose `build.gradle` starting the simulator changes, until the user agrees or cancels */
type SimulationTarget = { module: string | null; changes: readonly string[] };
type SimulationRequest = SimulationTarget & { project: SimulatorProject };
export const gradleChangesStore = createAtom<SimulationRequest | undefined>(undefined);

/** Whether this window started the running simulation, so only it says when the simulation stops on its own */
let startedHere = false;
let startingToast: string | undefined;

function finishStarting(): void {
	if (startingToast !== undefined) {
		toastManager.close(startingToast);
		startingToast = undefined;
	}
}

function checkConnection(): void {
	const { live } = sourcesStore.get();
	if (live?.host !== simulatorHost || (live.status !== 'connecting' && live.status !== 'reconnecting')) {
		finishStarting();
	}
}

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

function showError(error: unknown, project: SimulatorProject): void {
	const file = <Code size="inherit">build.gradle</Code>;
	let description;
	if (error === 'missing-build-file') {
		description = (
			<>
				<Code size="inherit">{project.path}</Code>
				{" doesn't have a "}
				{file}
			</>
		);
	} else if (error === 'root-websocket-server') {
		description = (
			<>Remove the WebSocket server line from the root {file} and try again. GradleRIO isn&apos;t applied there.</>
		);
	} else if (error === 'missing-robot-build') {
		description = <>Couldn&apos;t find a robot {file} that applies GradleRIO.</>;
	} else {
		description = String(error);
	}
	toastManager.add({ type: 'error', title: "Couldn't start the simulator", description });
}

/** Runs the project's simulation, its `build.gradle` already set up or agreed to, and connects the live session to it */
export async function launchSimulator({ project, module, changes }: SimulationRequest): Promise<void> {
	gradleChangesStore.set(undefined);
	const generation = sourceState.liveGeneration;
	const hadRecording = sourceState.liveData?.start !== undefined;
	if (!STUDIO_DESKTOP || !(await confirmSimulatorSwitch(simulatorHost))) {
		return;
	}
	try {
		await invoke('start_simulator', { path: project.path, module, changes });
	} catch (error) {
		showError(error, project);
		return;
	}
	startedHere = true;
	updateSimulatorSettings({ lastProject: project.path });
	if (generation !== sourceState.liveGeneration) {
		return;
	}
	startingToast = toastManager.add({
		type: 'loading',
		title: 'Starting simulator…',
		description: module ?? project.name,
	});
	if (!(await connectLocalSimulator(hadRecording))) {
		stopSimulator(project.path);
	}
	checkConnection();
}

/** Starts the project's simulation, asking first when its `build.gradle` needs changes */
export async function startSimulator(project: SimulatorProject, restartModule?: string | null): Promise<void> {
	if (!STUDIO_DESKTOP) {
		return;
	}
	let targets: SimulationTarget[];
	try {
		targets = await invoke<SimulationTarget[]>('simulator_targets', { path: project.path });
	} catch (error) {
		showError(error, project);
		return;
	}
	function selectTarget(target: SimulationTarget) {
		const request = { project, ...target };
		if (target.changes.length > 0) {
			gradleChangesStore.set(request);
		} else {
			void launchSimulator(request);
		}
	}
	if (restartModule !== undefined) {
		const target = targets.find((candidate) => candidate.module === restartModule);
		if (target === undefined) {
			showError('The Gradle project changed. Start the simulator again.', project);
		} else {
			selectTarget(target);
		}
		return;
	}
	if (targets.length === 1) {
		selectTarget(targets[0]!);
		return;
	}
	openCommandPaletteAt({
		label: 'Start simulator',
		items: () =>
			targets.map((target) => ({
				id: `simulator:${project.path}:${target.module}`,
				label: target.module ?? project.name,
				icon: PlayIcon,
				kind: 'Command',
				run: () => selectTarget(target),
			})),
	});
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

export function canStartOrRestartSimulator(): boolean {
	return runningSimulatorStore.get() === undefined || stoppableSimulatorStore.get() !== undefined;
}

/** F5 restarts the running project even if another window started it or the default project changed. */
export function runStartSimulator(): void {
	const running = runningSimulatorStore.get();
	if (running !== undefined) {
		restartSimulator(running);
		return;
	}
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

export function stopSimulator(project: string): void {
	if (STUDIO_DESKTOP && stoppableSimulatorStore.get() === project) {
		void invoke('stop_simulator', { restart: false });
	}
}

export function restartSimulator(project: string | undefined): void {
	if (STUDIO_DESKTOP && project !== undefined && stoppableSimulatorStore.get() === project) {
		void invoke('stop_simulator', { restart: true });
	}
}

type Exited = {
	path: string;
	module: string | null;
	restartWindow: string | null;
	stopped: boolean;
	success: boolean;
	output: string[];
};

/** Follows the simulation Studio runs, which any window can start or stop */
export async function watchSimulator(): Promise<void> {
	if (!STUDIO_DESKTOP) {
		return;
	}
	watchRobotProjects();
	subscribeSource(checkConnection);
	await listen<string>('simulator-started', ({ payload }) => runningSimulatorStore.set(payload));
	await listen<Exited>('simulator-exited', ({ payload }) => {
		finishStarting();
		runningSimulatorStore.set(undefined);
		const show = startedHere && !payload.stopped;
		startedHere = false;
		if (payload.restartWindow === getCurrentWindow().label) {
			const { path, module } = payload;
			void startSimulator({ path, name: folderName({ path }) }, module);
		} else if (show) {
			toastManager.add({
				...(payload.success ? {} : { type: 'error' as const }),
				title: 'The simulator stopped',
				description: payload.output.join('\n'),
			});
		}
	});
	runningSimulatorStore.set((await invoke<string | null>('simulator_running')) ?? undefined);
}

export async function chooseSimulatorSession(): Promise<void> {
	try {
		const sessions = await simulatorSessions();
		if (sessions.length === 0) {
			toastManager.add({
				title: 'No simulator sessions found',
				description: (
					<>
						Run <Code size="inherit">wpilib-simulator start</Code> in a Java robot project.
					</>
				),
			});
			return;
		}
		const labels = projectLabels(sessions);
		openCommandPaletteAt({
			label: 'Watch simulator session',
			items: () =>
				sessions.map((session) => ({
					id: `session:${session.id}`,
					label: session.name,
					detail: labels.get(session.project),
					tooltip: session.project,
					keywords: [session.project],
					icon: PlayIcon,
					kind: 'Command',
					run: () => void watchSession(sessionHost(session)),
				})),
		});
	} catch (error) {
		toastManager.add({ type: 'error', title: "Couldn't list simulator sessions", description: String(error) });
	}
}

export const sessionEntries = STUDIO_DESKTOP
	? [{ label: 'Watch simulator session…', onSelect: () => void chooseSimulatorSession() }]
	: [];
