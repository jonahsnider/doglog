// Shares, saves, and removes the team's Cloud robot projects, see the cloud-robot-projects spec. Syncing them is in
// `./cloud-robot-sync`, using them on this device in `@/three/cloud-robots`. Studio only changes them when asked.
import { ConvexError } from 'convex/values';
import { toastManager } from '@/components/toast';
import { createId } from '@doglog/dashboards/lib/random-id';
import type { UploadSource } from '@/storage/client';
import { teamStorageStore } from '@/storage/team-storage';
import {
	cacheModel,
	cantReachModels,
	cloudDraftStore,
	type CloudModel,
	type CloudProject,
	type CloudProjectData,
	cloudProject,
	latestCloudProject,
	putCloudProject,
	robotNames,
	setCloudProjects,
	sha256,
	storagePath,
} from '@/three/cloud-robots';
import type { ReadProjectFile, RobotConfig } from '@/three/robot-config';
import { folderName, projectFileReader, type RobotProject } from '@/three/robot-projects';
import { api } from '../../../cloud/convex/_generated/api.js';
import { cloudClient } from './deployment';
import { type CloudSession, cloudReadyStore, cloudSessionStore } from './session';
import { projectPurpose, teamProjects } from './cloud-robot-sync';
import { type TeamCodec, teamCodecStore } from './team-secret';

/** Matches `maxProjectLength` in `cloud/convex/robotProjects.ts` */
const maxDataLength = 900_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Changes to Cloud projects reach every member, so they need a live Cloud connection and aren't queued */
export function live(action: string): { session: CloudSession; codec: TeamCodec } {
	const session = cloudSessionStore.get();
	const codec = teamCodecStore.get();
	if (!session || typeof codec !== 'object' || !cloudReadyStore.get()) {
		throw new Error(`Connect to DogLog Cloud to ${action}`);
	}
	return { session, codec };
}

function cloudMessage(error: unknown): unknown {
	return error instanceof ConvexError && typeof error.data === 'string'
		? new Error(error.data, { cause: error })
		: error;
}

export async function saveProject(
	{ session, codec }: { session: CloudSession; codec: TeamCodec },
	projectId: string,
	revision: number | null,
	data: CloudProjectData,
): Promise<void> {
	const encoded = await codec.encode(projectPurpose(projectId), encoder.encode(JSON.stringify(data)));
	if (encoded.data.byteLength > maxDataLength) {
		throw new Error("The robot project's config is too big for Cloud");
	}
	let next: number;
	try {
		next = await cloudClient.mutation(api.robotProjects.save, {
			membershipId: session.membershipId,
			epoch: codec.epoch,
			projectId,
			revision,
			...encoded,
		});
	} catch (error) {
		throw cloudMessage(error);
	}
	putCloudProject(session.teamId, cloudProject(projectId, next, data));
}

/** Robot names are unique across the team's Cloud projects, see the spec's one Cloud project per robot name */
function checkNames(teamId: string, projectId: string | undefined, names: readonly string[]): void {
	for (const other of teamProjects(teamId)) {
		const taken = other.projectId === projectId ? undefined : names.find((name) => other.robots.includes(name));
		if (taken !== undefined) {
			throw new Error(`Another Cloud robot project has a robot named ${taken}`);
		}
	}
}

/**
 * Save a Cloud project's config from the Robot editor, keeping its models. A draft's first save uploads its models and
 * creates the project, see `CloudDraft`.
 */
export async function saveCloudConfig(opened: CloudProject, config: string): Promise<void> {
	const context = live('save Cloud robots');
	const { teamId } = context.session;
	const names = robotNames(config);
	const draft = cloudDraftStore.get();
	const latest = latestCloudProject(opened);
	if (latest.revision === 0 && draft?.project.projectId === latest.projectId) {
		checkNames(teamId, undefined, names);
		const why = latest.models.length > 0 ? cantReachModels() : undefined;
		if (why !== undefined) {
			throw new Error(why);
		}
		const folder = uniqueFolder(teamId, names[0] ?? draft.name);
		const files = latest.models.map((model) => ({ ...model, bytes: draft.bytes.get(model.sha256)! }));
		if (files.length > 0) {
			await uploadModels(folder, files);
		}
		await saveProject(context, latest.projectId, null, { folder, file: latest.file, config, models: latest.models });
		// Edited from Cloud from now on, see `latestCloudProject()`
		cloudDraftStore.set(undefined);
		return;
	}
	const project = teamProjects(teamId).find((other) => other.projectId === opened.projectId);
	if (project === undefined) {
		throw new Error('This robot project was removed from Cloud');
	}
	checkNames(teamId, project.projectId, names);
	const { folder, file, models } = project;
	await saveProject(context, project.projectId, project.revision, { folder, file, config, models });
}

/** A folder name for a new project in the team's storage, see the spec's Cloud project folder */
function uniqueFolder(teamId: string, name: string): string {
	const base = name.replaceAll(/[/\\]/gu, '-').trim() || 'robot';
	const taken = new Set(teamProjects(teamId).map(({ folder }) => folder));
	let folder = base;
	for (let number = 2; taken.has(folder); number += 1) {
		folder = `${base}-${number}`;
	}
	return folder;
}

/** A project's `doglog.jsonc`, or its `doglog.json` without one, `undefined` without either */
export async function readConfigFile(
	read: ReadProjectFile,
): Promise<{ file: 'doglog.jsonc' | 'doglog.json'; text: string } | undefined> {
	const [jsonc, json] = await Promise.all([read('doglog.jsonc'), read('doglog.json')]);
	if (jsonc !== undefined) {
		return { file: 'doglog.jsonc', text: decoder.decode(jsonc) };
	}
	return json === undefined ? undefined : { file: 'doglog.json', text: decoder.decode(json) };
}

/** A model to upload, with its path on the desktop app's computer when it has one */
export type ModelFile = CloudModel & { readonly bytes: ArrayBuffer; readonly localPath?: string | undefined };

export async function modelFile(path: string, bytes: ArrayBuffer, localPath?: string): Promise<ModelFile> {
	return { path, size: bytes.byteLength, sha256: await sha256(bytes), bytes, localPath };
}

/** The models a project's robots use, by their paths in the project */
export function modelPaths(robots: readonly RobotConfig[]): Set<string> {
	return new Set(
		robots.flatMap(({ body, parts }) =>
			[...(body ? [body.file] : []), ...parts.flatMap(({ source }) => ('file' in source ? [source.file] : []))].map(
				(path) => path.replaceAll('\\', '/'),
			),
		),
	);
}

/** Upload the models that changed since `previous`, one at a time with a progress toast */
export async function uploadModels(
	folder: string,
	files: readonly ModelFile[],
	previous: readonly CloudModel[] = [],
): Promise<void> {
	const { createStorage } = await import('@/storage/client');
	const storage = createStorage(teamStorageStore.get()!.connection);
	const changed = files.filter(
		({ path, sha256: hash }) => !previous.some((model) => model.path === path && model.sha256 === hash),
	);
	const total = changed.reduce((sum, { size }) => sum + size, 0);
	const toastId = 'cloud-robot-upload';
	let done = 0;
	const showProgress = (path: string, uploaded: number) =>
		toastManager.update(toastId, {
			type: 'loading',
			title: 'Uploading robot models',
			description: path,
			progress: { value: done + uploaded, max: total },
		});
	const upload = async ({ path, size, sha256: hash, bytes, localPath }: ModelFile) => {
		// The same model from the same place continues where an earlier upload stopped
		const id = `robot-model:${folder}/${path}:${hash}`;
		const source: UploadSource =
			STUDIO_DESKTOP && localPath !== undefined
				? { id, size, localPath }
				: { id, size, file: new File([bytes], path.split('/').at(-1)!) };
		const signal = new AbortController().signal;
		await storage.upload(storagePath(folder, path), source, (uploaded) => showProgress(path, uploaded), signal);
		done += size;
		// Kept so this device doesn't download what it uploaded
		await cacheModel(hash, bytes);
	};
	try {
		for (const file of changed) {
			// react-doctor-disable-next-line react-doctor/async-await-in-loop -- One at a time, so the progress is one bar
			await upload(file); // oxlint-disable-line no-await-in-loop
		}
	} finally {
		toastManager.close(toastId);
	}
}

/**
 * Share an added project with the team, replacing the Cloud project with any of its robots. Uploads the models its
 * robots use before the config, so a failed upload keeps the previous config. Returns why the models weren't uploaded,
 * when the device can't reach the team's storage.
 */
export async function shareRobotProject(project: RobotProject): Promise<string | undefined> {
	const context = live('share robot projects');
	const { teamId } = context.session;
	const read = projectFileReader(project);
	const [{ readRobotConfigs }, config] = await Promise.all([import('@/three/robot-config'), readConfigFile(read)]);
	if (config === undefined) {
		throw new Error('Only projects with a doglog.jsonc can be shared');
	}
	const robots = await readRobotConfigs(read);
	const names = new Set(robots.map(({ name }) => name));
	const matches = teamProjects(teamId).filter((other) => other.robots.some((name) => names.has(name)));
	if (matches.length > 1) {
		throw new Error(`Its robots are in ${matches.length} Cloud projects, remove all but one first`);
	}
	const [existing] = matches;
	const paths = modelPaths(robots);
	const files = await Promise.all(
		[...paths].map(async (path) => {
			const bytes = await read(path);
			if (bytes === undefined) {
				throw new Error(`The project's folder doesn't have ${path}`);
			}
			return modelFile(path, bytes, project.path === undefined ? undefined : `${project.path}/${path}`);
		}),
	);
	const folder = existing?.folder ?? uniqueFolder(teamId, folderName(project));
	const previous = existing?.models ?? [];
	const why = cantReachModels();
	if (why === undefined) {
		await uploadModels(folder, files, previous);
	}
	// Models it no longer uses stay until they're removed, models that weren't uploaded keep their earlier copies
	const models =
		why === undefined
			? [
					...files.map(({ path, size, sha256: hash }) => ({ path, size, sha256: hash })),
					...previous.filter(({ path }) => !paths.has(path)),
				]
			: previous;
	await saveProject(context, existing?.projectId ?? createId(), existing?.revision ?? null, {
		folder,
		file: config.file,
		config: config.text,
		models,
	});
	return why;
}

/** Share or upload a project again, with a toast either way */
export async function shareWithToast(project: RobotProject, update: boolean): Promise<void> {
	try {
		const why = await shareRobotProject(project);
		toastManager.add({
			type: why === undefined ? 'success' : 'warning',
			title: update ? 'Uploaded to Cloud' : 'Shared with your team',
			description: why === undefined ? undefined : `Without its models. ${why}.`,
		});
	} catch (error) {
		toastManager.add({
			type: 'error',
			title: update ? "Couldn't upload the project" : "Couldn't share the project",
			description: error instanceof Error ? error.message : String(error),
		});
	}
}

/** Remove a project from Cloud, then its folder from the team's storage when it can be reached */
export async function removeCloudProject(project: CloudProject): Promise<void> {
	const { session } = live('remove Cloud robot projects');
	await cloudClient.mutation(api.robotProjects.remove, { projectId: project.projectId });
	setCloudProjects(
		session.teamId,
		teamProjects(session.teamId).filter((other) => other.projectId !== project.projectId),
	);
	if (cantReachModels() === undefined) {
		const { createStorage } = await import('@/storage/client');
		// Models left behind show in the storage's files
		await createStorage(teamStorageStore.get()!.connection)
			.remove(storagePath(project.folder, ''))
			.catch(() => {});
	}
}
