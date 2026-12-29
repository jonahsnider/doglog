import { sessionUrls, type SimulatorSession } from 'wpilib-simulator';
import { invoke } from '@tauri-apps/api/core';

export function simulatorSessions(): Promise<SimulatorSession[]> {
	return invoke<SimulatorSession[]>('simulator_sessions');
}

// Record the owner's identity so a restored window never reconnects to a reused port.
export function sessionHost(session: SimulatorSession): string {
	return `simulator:${session.id}:${session.name}`;
}

export function sessionName(host: string): string | undefined {
	return host.startsWith('simulator:') ? host.split(':')[2] : undefined;
}

let selected: SimulatorSession | undefined;
export function selectSession(session: SimulatorSession) {
	selected = session;
	return sessionUrls(session);
}

export function sessionProject(host: string): string | undefined {
	return selected && sessionHost(selected) === host ? selected.project : undefined;
}

export function sessionAt(host: string) {
	return selected && sessionHost(selected) === host ? sessionUrls(selected) : undefined;
}

/** Show only enough trailing folders to tell the projects in a picker apart. */
export function projectLabels(sessions: readonly { project: string | undefined }[]): Map<string, string> {
	const paths = new Set(sessions.map(({ project }) => project).filter((path) => path !== undefined));
	const labels = new Map<string, string>();
	if (paths.size < 2) {
		return labels;
	}
	const projects = Array.from(paths, (path) => ({ path, parts: path.split(/[/\\]/u) }));
	for (const { path, parts } of projects) {
		let depth = 1;
		let label = parts.at(-1)!;
		while (
			depth < parts.length &&
			projects.some((other) => other.path !== path && other.parts.slice(-depth).join('/') === label)
		) {
			depth++;
			label = parts.slice(-depth).join('/');
		}
		labels.set(path, label);
	}
	return labels;
}
