// The team's Cloud robot projects on this device, see the cloud-robot-projects spec. Their configs come from Cloud and
// their models from the team's storage, both kept in IndexedDB so Cloud robots are drawn offline. Kept free of Convex
// imports like `@/cloud/session`, see `@/cloud/cloud-robot-projects` for syncing and sharing them.
import { createAtom } from '@tanstack/store';
import { clear, createStore, del, get, keys, set } from 'idb-keyval';
import { parse } from 'jsonc-parser';
import { uint8ArrayToHex } from 'uint8array-extras';
import * as z from 'zod';
import { embedded } from '@/embed/mode';
import { createId } from '@doglog/dashboards/lib/random-id';
import { joinPath, reachableFromWeb } from '@/storage/connection';
import { teamStorageStore } from '@/storage/team-storage';

const modelSchema = z.object({
	path: z.string().min(1),
	size: z.number(),
	sha256: z.string().regex(/^[0-9a-f]{64}$/u),
});

/** What Cloud keeps of a project, as JSON, encrypted with end-to-end encryption, see `robotProjects.data` */
export const cloudProjectDataSchema = z.object({
	/** The project's folder in the team's storage, in `robots/`, named when it was first shared */
	folder: z.string().regex(/^[^/\\]+$/u),
	file: z.enum(['doglog.jsonc', 'doglog.json']),
	/** The config as written, comments included */
	config: z.string(),
	/** Every model uploaded to the project, by its path in the project */
	models: z.array(modelSchema),
});

export type CloudModel = z.infer<typeof modelSchema>;
export type CloudProjectData = z.infer<typeof cloudProjectDataSchema>;

export type CloudProject = CloudProjectData & {
	readonly projectId: string;
	readonly revision: number;
	/** The names of the robots in `config` */
	readonly robots: readonly string[];
	/** In a native app's widgets, why the models that aren't on the device can't be downloaded, if they can't */
	readonly modelsNote?: string | undefined;
};

/** The names of a config's robots, without reading the rest of it */
export function robotNames(config: string): string[] {
	const json: unknown = parse(config, [], { allowTrailingComma: true });
	const robots = z
		.object({ robots: z.array(z.object({ name: z.string() }).catch({ name: '' })) })
		.catch({ robots: [] })
		.parse(json).robots;
	return robots.map(({ name }) => name).filter((name) => name !== '');
}

export function cloudProject(projectId: string, revision: number, data: CloudProjectData): CloudProject {
	return { ...data, projectId, revision, robots: robotNames(data.config) };
}

type Saved = { readonly teamId: string; readonly projects: readonly CloudProject[] };

const projectsCache = createStore('doglog-cloud-robot-projects', 'projects');
const modelsCache = createStore('doglog-cloud-robot-models', 'models');

/** The team's Cloud projects, `undefined` until they're read from the device */
export const cloudProjectsStore = createAtom<Saved | undefined>(undefined);

/** The hashes of the models on this device, `undefined` until they're read */
export const cachedModelsStore = createAtom<ReadonlySet<string> | undefined>(undefined);

let loading: Promise<void> | undefined;
let cleared = false;

/** Read the Cloud projects saved on the device, once */
export function loadCloudProjects(): Promise<void> {
	loading ??= embedded
		? Promise.resolve()
		: get<Saved>('projects', projectsCache).then(
				(saved) => {
					// Projects from Cloud arriving while they're read are newer, and ones cleared while they're read stay forgotten
					if (cloudProjectsStore.get() === undefined && !cleared && saved !== undefined) {
						cloudProjectsStore.set(saved);
						// Models that didn't download before, ex. offline, are downloaded once Studio starts again
						void downloadModels();
					}
					return undefined;
				},
				() => undefined,
			);
	return loading;
}

/**
 * Replace the team's Cloud projects on this device, keeping the objects of unchanged ones so their robots aren't loaded
 * again, then download their models in the background
 */
export function setCloudProjects(teamId: string, projects: readonly CloudProject[]): void {
	const current = cloudProjectsStore.get();
	const old = new Map(
		current?.teamId === teamId ? current.projects.map((project) => [project.projectId, project]) : [],
	);
	const next = projects.map((project) => {
		const existing = old.get(project.projectId);
		return existing?.revision === project.revision ? existing : project;
	});
	if (
		current?.teamId === teamId &&
		next.length === current.projects.length &&
		next.every((project, index) => project === current.projects[index])
	) {
		return;
	}
	const saved = { teamId, projects: next };
	cloudProjectsStore.set(saved);
	void set('projects', saved, projectsCache).catch(() => {});
	void downloadModels();
}

/** Add or replace one project, ex. right after saving it, before Cloud's list says it changed */
export function putCloudProject(teamId: string, project: CloudProject): void {
	const current = cloudProjectsStore.get();
	const others =
		current?.teamId === teamId ? current.projects.filter((other) => other.projectId !== project.projectId) : [];
	setCloudProjects(teamId, [...others, project]);
}

/** Forget the team's Cloud projects and their models, ex. after signing out or leaving the team */
export function clearCloudProjects(): void {
	cleared = true;
	if (cloudProjectsStore.get() !== undefined) {
		cloudProjectsStore.set(undefined);
	}
	cloudDraftStore.set(undefined);
	cachedModelsStore.set(new Set<string>());
	void clear(projectsCache).catch(() => {});
	void clear(modelsCache).catch(() => {});
}

export async function sha256(bytes: ArrayBuffer): Promise<string> {
	return uint8ArrayToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

/** Where a project's model is in the team's storage */
export function storagePath(folder: string, path: string): string {
	return joinPath('robots', folder, path.replaceAll('\\', '/'));
}

/** Why this device can't reach the team's storage for Cloud robots' models, `undefined` when it can */
export function cantReachModels(): string | undefined {
	const storage = teamStorageStore.get();
	if (storage === null) {
		return "Cloud robots' models need your team's storage";
	}
	return STUDIO_NATIVE || reachableFromWeb(storage.connection)
		? undefined
		: "Your team's storage needs the desktop app to load Cloud robots' models";
}

/**
 * A Cloud robot set up from a model in the Robot editor, before it's saved. Its project has revision 0 and isn't in
 * Cloud, and its models are only in `bytes`, by hash, until saving uploads them, see the spec's make a Cloud robot from
 * a model.
 */
export type CloudDraft = {
	readonly name: string;
	readonly project: CloudProject;
	readonly bytes: ReadonlyMap<string, ArrayBuffer>;
};

export const cloudDraftStore = createAtom<CloudDraft | undefined>(undefined);

/** A draft's config before its first robot is saved */
export const draftConfig = '{\n\t"robots": [],\n}\n';

/** Start a Cloud robot by name, or from a model named after its file */
export async function createCloudDraft(file: string, bytes?: ArrayBuffer): Promise<CloudDraft> {
	const name = bytes === undefined ? file : file.replace(/\.glb$/iu, '') || 'Robot';
	const model = bytes && { path: file, size: bytes.byteLength, sha256: await sha256(bytes) };
	const project = cloudProject(createId(), 0, {
		folder: '',
		file: 'doglog.jsonc',
		config: draftConfig,
		models: model ? [model] : [],
	});
	const draft = { name, project, bytes: new Map(model ? [[model.sha256, bytes]] : []) };
	cloudDraftStore.set(draft);
	return draft;
}

/** Keep a model on the device by its contents' hash, ex. one this device just uploaded */
export function cacheModel(hash: string, bytes: ArrayBuffer): Promise<void> {
	return set(hash, bytes, modelsCache).then(
		() => cachedModelsStore.set(new Set([...(cachedModelsStore.get() ?? []), hash])),
		() => {},
	);
}

/** Download a model from the team's storage, keeping it when it's the one the project names */
async function downloadModel(project: CloudProject, model: CloudModel): Promise<ArrayBuffer> {
	const why = embedded ? project.modelsNote : cantReachModels();
	if (why !== undefined) {
		throw new Error(why);
	}
	if (embedded) {
		// The native app's Cloud window downloads it, then sends the project again
		throw new Error(`${model.path} hasn't downloaded to this device yet`);
	}
	const { createStorage, StorageError } = await import('@/storage/client');
	let bytes: ArrayBuffer;
	try {
		bytes = await createStorage(teamStorageStore.get()!.connection).read(storagePath(project.folder, model.path));
	} catch (error) {
		throw new Error(
			error instanceof StorageError && error.status === 404
				? `${model.path} isn't in your team's storage`
				: `Couldn't load ${model.path} from your team's storage: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	}
	// A model replaced while it downloaded is still drawn, and kept once the project names it
	if ((await sha256(bytes)) === model.sha256) {
		await cacheModel(model.sha256, bytes);
	}
	return bytes;
}

const configFiles = new Set(['doglog.jsonc', 'doglog.json', 'config.json']);

/**
 * The latest copy of a project, ex. for the Robot editor, which keeps the copy it opened while its saves replace it.
 * The copy itself after it's removed from Cloud.
 */
export function latestCloudProject(project: CloudProject): CloudProject {
	const draft = cloudDraftStore.get()?.project;
	return (
		cloudProjectsStore.get()?.projects.find((other) => other.projectId === project.projectId) ??
		(draft?.projectId === project.projectId ? draft : project)
	);
}

/** Reads a Cloud project's config and models, like a project folder's files, see `projectFileReader()` */
export function cloudFileReader(opened: CloudProject): (file: string) => Promise<ArrayBuffer | undefined> {
	return async (file) => {
		const project = latestCloudProject(opened);
		const path = file.replaceAll('\\', '/');
		if (path === project.file) {
			return new TextEncoder().encode(project.config).buffer;
		}
		const model = project.models.find((other) => other.path === path);
		if (model === undefined) {
			// The other configs `readRobotConfigs()` looks for
			if (configFiles.has(path)) {
				return undefined;
			}
			throw new Error(
				(embedded ? project.modelsNote : cantReachModels()) ?? `${path} wasn't uploaded with the Cloud project`,
			);
		}
		return (
			cloudDraftStore.get()?.bytes.get(model.sha256) ??
			(await get<ArrayBuffer>(model.sha256, modelsCache).catch(() => undefined)) ??
			downloadModel(project, model)
		);
	};
}

/**
 * Download every Cloud project's models that aren't on the device, one at a time, and forget the ones no project uses.
 * One window per device downloads them, see the cloud-robot-projects spec's load Cloud projects on every device.
 */
async function downloadModels(): Promise<void> {
	if (embedded || !('locks' in navigator)) {
		return;
	}
	// Waiting windows find the models the first one downloaded
	await navigator.locks.request('doglog-cloud-robot-models', async () => {
		// Before the projects are read, every model would look unused
		const projects = cloudProjectsStore.get()?.projects;
		if (projects === undefined) {
			return;
		}
		const used = new Set(projects.flatMap(({ models }) => models.map(({ sha256: hash }) => hash)));
		const cached = new Set((await keys(modelsCache).catch(() => [])).map(String));
		await Promise.all([...cached].filter((hash) => !used.has(hash)).map((hash) => del(hash, modelsCache)));
		cachedModelsStore.set(new Set([...cached].filter((hash) => used.has(hash))));
		for (const project of projects) {
			for (const model of project.models) {
				if (!cached.has(model.sha256) && cantReachModels() === undefined) {
					cached.add(model.sha256);
					// Failures are tried again when the projects or the storage change, or a widget draws the robot
					const download = downloadModel(project, model).catch(() => undefined);
					// react-doctor-disable-next-line react-doctor/async-await-in-loop -- One at a time, so phones don't download every model at once
					await download; // oxlint-disable-line no-await-in-loop
				}
			}
		}
	});
}

// Models that couldn't be downloaded before the team's storage was set up are downloaded once it is
teamStorageStore.subscribe(() => void downloadModels());
