// References to sources that extensions can save, see `SourceResourceRef`
import { type LogSource, type Source, getSources, sourceId, sourceList, sourceState } from '@/data/source-store';
import type { DataSet } from '@/data/data-set';
import { createId } from '@doglog/dashboards/lib/random-id';
import type { Source as ExtensionSource } from '../../../packages/extension-sdk/src/protocol';
import type { SourceResourceRef } from '../../../packages/extension-sdk/src/resources';

// The live session's source ID is always `live`, so its data tells apart sessions
const sessions = new WeakMap<DataSet, string>();

function sessionId(source: Source): string {
	if (source.type === 'log') {
		return source.id;
	}
	const data = sourceState.liveData;
	if (!data) {
		return sourceId(source);
	}
	let id = sessions.get(data);
	if (id === undefined) {
		id = createId();
		sessions.set(data, id);
	}
	return id;
}

/** Where a log opened from the team's storage is in Cloud, which stays the same when it's moved there */
export function cloudFile({ run, fileName }: LogSource) {
	const file = run?.logs.find((log) => log.name === fileName)?.fileId;
	return run?.id !== undefined && file !== undefined ? { run: run.id, file } : undefined;
}

/** A log's contents identify it once they're all read. Until then, and for live data, only this window can find it. */
export function sourceRef(source: Source): SourceResourceRef {
	if (source.type === 'log' && typeof source.recordingId === 'string') {
		const cloud = cloudFile(source);
		return {
			type: 'source',
			kind: 'recording',
			id: source.recordingId,
			name: source.fileName,
			...(cloud && { cloud }),
		};
	}
	return { type: 'source', kind: 'session', id: sessionId(source) };
}

/** The open source a reference is to, whether or not it's visible or has loaded */
export function findSource(ref: SourceResourceRef): Source | undefined {
	const sources = getSources();
	if (ref.kind === 'session') {
		return sourceList(sources).find((source) => sessionId(source) === ref.id);
	}
	// Not by its Cloud file, since an upload to the same path replaces what's in it
	return sources.logs.find((log) => log.recordingId === ref.id);
}

/** A source as extensions see it */
export function describeSource(source: Source): ExtensionSource {
	const name = source.type === 'live' ? 'Live' : source.fileName;
	return { id: sourceId(source), name, type: source.type, ref: sourceRef(source) };
}
