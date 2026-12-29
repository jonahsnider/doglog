import type { DataSet } from './data-set';
import { swapLiveRecording, type LiveRecording } from './recording';
import { sourcesStore, sourceState } from './source-store';
import { sessionName, sessionProject } from '@/simulator/session';

type History = { project: string | undefined; data: DataSet; recording: LiveRecording | undefined };
const histories = new Map<string, History>();
let resumed: { host: string; project: string | undefined } | undefined;

export function watchedProject(host: string) {
	return sessionProject(host) ?? (resumed?.host === host ? resumed.project : undefined);
}

export function previousSimulators() {
	return Array.from(histories, ([host, { project, data }]) => ({ host, project, start: data.start }));
}

/** Called after stopping the previous NT client. Only the selected run receives samples. */
export function switchHistory(host: string): DataSet | undefined {
	const previous = sourcesStore.get().live?.host;
	const data = sourceState.liveData;
	const next = histories.get(host);
	histories.delete(host);
	const recording = swapLiveRecording(next?.recording);
	if (previous !== undefined && sessionName(previous) !== undefined && data?.start !== undefined) {
		recording?.setPaused(true);
		histories.set(previous, { data, recording, project: watchedProject(previous) });
	} else {
		recording?.delete();
	}
	resumed = next && { host, project: next.project };
	return next?.data;
}
