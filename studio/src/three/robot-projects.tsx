// oxlint-disable max-lines -- Adding projects, from pickers, drops, and AdvantageScope's robots, shares the saved projects
// IndexedDB keeps desktop paths, browser directory handles, or copies when the browser only provides files.
import {
	modelKey,
	projectDirectory,
	separateModels,
	readCopy,
	droppedProjectCopy,
	pickProjectCopy,
	type ProjectCopy,
} from '@/three/project-copy';
import { modelPaths, withFolderRobots } from '@/three/project-files';
import { createId } from '@doglog/dashboards/lib/random-id';
import { embedded } from '@/embed/mode';
import { useSelector } from '@tanstack/react-store';
import { Code } from '@astryxdesign/core/Code';
import { isValidElement, type ReactElement, useEffect, useState } from 'react';
import { createAtom } from '@tanstack/store';
import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { get, setMany, delMany, update } from 'idb-keyval';
import * as z from 'zod';
import { toastManager } from '@/components/toast';
import { createPersistedAtom } from '@/lib/persisted-store';
import {
	type CloudProject,
	cloudFileReader,
	cloudProjectsStore,
	latestCloudProject,
	loadCloudProjects,
} from '@/three/cloud-robots';
import type { ListProjectFolders, ReadProjectFile, RobotConfig } from '@/three/robot-config';
import {
	type DeviceNames,
	defaultRobotDimensions,
	type RobotDimensions,
} from '@doglog/dashboards/three/project-schema';
import { loadRobotDevices, robotDevicesStore, saveRobotDevices } from '@/three/robot-devices';
import type { PartEntry } from '@doglog/dashboards/three/robot-parts';
import { robotPartsStore } from '@/three/robot-parts-store';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';

/** A robot in a project the user added, a project with several robots has an entry for each */
export type RobotProject = {
	/** The robot's name from its config, robots are picked by name so shared dashboards work on other devices */
	readonly name: string;
	/** The project folder on desktop */
	readonly path?: string;
	/** The project folder on the web */
	readonly handle?: FileSystemDirectoryHandle;
	readonly copy?: ProjectCopy;
	/** The team's Cloud project, see the cloud-robot-projects spec */
	readonly cloud?: CloudProject;
	/** In an extension's frame, a robot whose files Studio reads, see `mirrorRobotProjects()` */
	readonly mirrored?: { readonly readConfig: () => Promise<RobotConfig>; readonly readFile: ReadProjectFile };
};

/** The robots of one project folder */
export type ProjectFolder = readonly [RobotProject, ...RobotProject[]];

const storageKey = 'doglog-studio:robot-projects';
const projectsStore = createAtom<readonly RobotProject[] | undefined>(undefined);
/** The projects grouped by folder, since a folder's robots are saved as separate projects */
const foldersStore = createAtom<readonly ProjectFolder[] | undefined>(undefined);
/** The robot picked last on this device, new robot widgets start with it. Empty before one is picked. */
const lastRobotStore = createPersistedAtom('last-robot', z.string().catch(''), '');

/** Remember a robot the user picked, so new robot widgets start with it */
export function rememberRobot(name: string): void {
	lastRobotStore.set(name);
}

/**
 * The robot new robot widgets and field widgets start with, saved in them so shared dashboards show it on every device:
 * the robot picked last on this device. `undefined` for the swerve drivebase, before one is picked, or after its project
 * is removed.
 */
export function getLastRobot(): string | undefined {
	const last = lastRobotStore.get();
	return last === '' || last === widgetOptions.robot.robot.default ? undefined : last;
}

function isSameFolder(a: RobotProject, b: RobotProject): Promise<boolean> {
	// A Cloud project that changed is a new object, so its robots load again
	if (a.path !== b.path || a.cloud !== b.cloud || a.copy?.id !== b.copy?.id) {
		return Promise.resolve(false);
	}
	return a.handle === undefined || b.handle === undefined
		? Promise.resolve(a.handle === b.handle)
		: a.handle.isSameEntry(b.handle);
}

function isSameProject(a: RobotProject, b: RobotProject): Promise<boolean> {
	return a.name === b.name && a.copy?.revision === b.copy?.revision ? isSameFolder(a, b) : Promise.resolve(false);
}

/** The saved projects without the robots of `project`'s folder, or with the same names as `names` */
async function savedProjectsWithout(
	saved: RobotProject[],
	project: RobotProject,
	replaced: ReadonlySet<string> = new Set(),
): Promise<RobotProject[]> {
	const same = await Promise.all(saved.map((other) => isSameFolder(other, project)));

	return saved.filter((other, index) => same[index] === false && !replaced.has(other.name));
}

/** Projects whose config or models changed in their folder, replaced by new objects so their robots load again */
const changedProjects = new WeakSet<RobotProject>();

async function loadProjects(): Promise<void> {
	// Embeds don't use projects added to Studio on the device, see the embedding spec
	const [local] = await Promise.all([
		embedded ? Promise.resolve([]) : get<RobotProject[]>(storageKey).then((saved) => saved ?? []),
		loadCloudProjects(),
	]);
	// Robots in projects added on the device are used instead of Cloud robots with the same names
	const localNames = new Set(local.map(({ name }) => name));
	const cloud = (cloudProjectsStore.get()?.projects ?? []).flatMap((project) =>
		project.robots.map((name): RobotProject => ({ name, cloud: project })),
	);
	const saved = [...local, ...cloud.filter(({ name }) => !localNames.has(name))];
	const current = (projectsStore.get() ?? []).filter((project) => !changedProjects.has(project));
	// Unchanged projects keep their objects, so their loaded models are kept, see `useLoadedRobot()`
	const projects = await Promise.all(
		saved.map(async (project) => {
			const same = await Promise.all(current.map((other) => isSameProject(project, other)));
			return current[same.indexOf(true)] ?? project;
		}),
	);
	const sameAsEarlier = await Promise.all(
		projects.map((project, index) =>
			Promise.all(projects.slice(0, index).map((other) => isSameFolder(other, project))),
		),
	);
	const folders: [RobotProject, ...RobotProject[]][] = [];
	for (const [index, project] of projects.entries()) {
		if (project.cloud !== undefined) {
			continue;
		}
		const earlier = projects[sameAsEarlier[index]!.indexOf(true)];
		const folder = earlier && folders.find((other) => other.includes(earlier));
		if (folder) {
			folder.push(project);
		} else {
			folders.push([project]);
		}
	}
	// Cloud projects are listed with every robot, even ones used from added projects
	for (const project of cloudProjectsStore.get()?.projects ?? []) {
		const [first, ...rest] = project.robots.map(
			(name) => projects.find((other) => other.cloud === project && other.name === name) ?? { name, cloud: project },
		);
		if (first) {
			folders.push([first, ...rest]);
		}
	}
	foldersStore.set(folders);
	projectsStore.set(projects);
}

/** Each robot's config and its models' versions when its folder was last read, empty when it couldn't be read */
const robotVersions = new WeakMap<RobotProject, string>();

type RefreshError = { readonly project: RobotProject; readonly error: unknown };

/**
 * Update the projects added from folders with the robots in their configs now, and load robots again whose config or
 * models changed, or all of them with `force`. Folders that can't be read, or whose config isn't valid while it's
 * edited, keep their robots, and are returned with why.
 */
async function refreshFolders(force: boolean): Promise<RefreshError[]> {
	const { readRobotConfigs } = await import('@/three/robot-config');
	const added = (projectsStore.get() ?? []).filter(({ cloud }) => cloud === undefined);
	const versions = new Map<string, string>();
	const updates: { folder: ProjectFolder; names: ReadonlySet<string> }[] = [];
	const errors: RefreshError[] = [];
	let changed = false;
	await Promise.all(
		(foldersStore.get() ?? []).map(async (folder) => {
			const [first] = folder;
			if (first.path === undefined && first.handle === undefined) {
				return;
			}
			try {
				const configs = await readRobotConfigs(projectFileReader(first));
				const read = await Promise.all(
					configs
						// Another project's robot with the same name is kept until the user adds this project again
						.filter(({ name }) => !added.some((other) => other.name === name && !folder.includes(other)))
						.map(async (config) => {
							const models = await Promise.all([...modelPaths([config])].map((file) => fileVersion(first, file)));
							return [config.name, JSON.stringify([config, models])] as const;
						}),
				);
				const names = new Set(read.map(([name]) => name));
				if (names.size > 0 && (names.size !== folder.length || folder.some((project) => !names.has(project.name)))) {
					updates.push({ folder, names });
				}
				for (const [name, version] of read) {
					versions.set(name, version);
				}
				for (const project of folder) {
					const before = robotVersions.get(project);
					if (force || (before !== undefined && before !== versions.get(project.name))) {
						changedProjects.add(project);
						changed = true;
					}
				}
			} catch (error) {
				for (const project of folder) {
					// Its robots couldn't load either, so they load once it can be read
					if (!robotVersions.has(project)) {
						robotVersions.set(project, '');
					}
				}
				errors.push({ project: first, error });
			}
		}),
	);
	if (updates.length > 0) {
		await update<readonly RobotProject[]>(storageKey, (saved = []) =>
			updates.reduce((projects, { folder, names }) => withFolderRobots(projects, folder, [...names]), saved),
		);
		if (
			updates.some(({ folder, names }) => folder.some(({ name }) => name === lastRobotStore.get() && !names.has(name)))
		) {
			lastRobotStore.set('');
		}
	}
	if (updates.length > 0 || changed) {
		await loadProjects();
	}
	for (const project of projectsStore.get() ?? []) {
		const version = versions.get(project.name);
		if (version !== undefined) {
			robotVersions.set(project, version);
		}
	}
	return errors;
}

let refreshing: Promise<unknown> = Promise.resolve();

/**
 * Read the added robots from their projects' folders again, see `refreshFolders()`, one refresh at a time so they don't
 * replace each other's projects
 */
export function refreshRobotConfigs(force = false): Promise<RefreshError[]> {
	const next = refreshing.then(() => readProjects(force));
	refreshing = next.catch(() => {});
	return next;
}

/** Load every robot in the added folders again, saying which folders couldn't be read */
export async function refreshRobots(): Promise<void> {
	const errors = await refreshRobotConfigs(true);
	for (const { project, error } of errors) {
		toastManager.add({
			type: 'error',
			title: `Couldn't refresh ${folderName(project)}`,
			description: error instanceof Error ? error.message : String(error),
			actionProps:
				error instanceof ProjectAccessError
					? { children: 'Allow access', onClick: () => void allowProjectAccess(project) }
					: undefined,
		});
	}
	if (errors.length === 0) {
		toastManager.add({ type: 'success', title: 'Refreshed robots' });
	}
}

/**
 * Refresh the projects, then their robots' device names and parts, keeping the saved ones of projects whose folders
 * can't be read, see `robotDevicesStore` and `robotPartsStore`
 */
async function readProjects(force: boolean): Promise<RefreshError[]> {
	const [{ readRobotConfigs }] = await Promise.all([
		import('@/three/robot-config'),
		loadRobotDevices(),
		loadProjects(),
	]);
	// react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- It refreshes the projects loaded above
	const errors = await refreshFolders(force);
	const saved = new Map(robotDevicesStore.get()?.map(({ robot, devices }) => [robot, devices]));
	const read = new Map<string, DeviceNames | undefined>();
	const savedParts = robotPartsStore.get();
	const parts: Record<string, PartEntry[]> = {};
	const used = new Set(projectsStore.get());
	await Promise.all(
		(foldersStore.get() ?? []).map(async (all) => {
			// Cloud robots used from added projects are read from those
			const [first, ...rest] = all.filter((project) => used.has(project));
			if (first === undefined) {
				return;
			}
			const folder: ProjectFolder = [first, ...rest];
			for (const { name } of folder) {
				if (savedParts[name] !== undefined) {
					parts[name] = savedParts[name];
				}
			}
			try {
				const configs = new Map(
					(await readRobotConfigs(projectFileReader(folder[0]))).map((config) => [config.name, config]),
				);
				for (const { name } of folder) {
					const config = configs.get(name);
					read.set(name, config?.devices);
					parts[name] =
						config?.parts.map(({ name: part, entry, motion }) => ({ name: part, entry, axis: motion.axis })) ?? [];
				}
			} catch {
				// Saved names are kept for a folder that can't be read, or whose config isn't valid while it's edited
			}
		}),
	);
	if (JSON.stringify(parts) !== JSON.stringify(savedParts)) {
		robotPartsStore.set(parts);
	}
	await saveRobotDevices(
		(projectsStore.get() ?? []).flatMap(({ name }) => {
			const devices = read.has(name) ? read.get(name) : saved.get(name);
			return devices && Object.keys(devices).length > 0 ? [{ robot: name, devices }] : [];
		}),
	);
	return errors;
}

let watchMirrored: (() => void) | undefined;

/** Show Studio's robots in an extension's frame. `watch` is called when a widget first needs them. */
export function mirrorRobotProjects(watch: (() => void) | undefined): void {
	watchMirrored = watch;
}

export function setMirroredProjects(projects: readonly RobotProject[] | undefined, lastRobot = ''): void {
	projectsStore.set(projects);
	lastRobotStore.set(lastRobot);
}

/** Call `listener` when the robots change, or which one was picked last */
export function subscribeRobotProjects(listener: () => void): () => void {
	const subscriptions = [projectsStore.subscribe(listener), lastRobotStore.subscribe(listener)];
	return () => {
		for (const { unsubscribe } of subscriptions) {
			unsubscribe();
		}
	};
}

/** The projects, loaded first if nothing has used them yet */
export async function loadedRobotProjects(): Promise<readonly RobotProject[]> {
	if (projectsStore.get() === undefined) {
		await refreshRobotConfigs();
	}
	return getRobotProjects();
}

let loading = false;

/**
 * Load the projects and read their configs the first time they're used, and again when the window is focused, since
 * other windows may have added or removed some and their folders may have changed
 */
export function watchRobotProjects(): void {
	if (import.meta.env.VITE_DOGLOG_WIDGETS === '1') {
		watchMirrored?.();
	} else if (!loading) {
		loading = true;
		void refreshRobotConfigs();
		window.addEventListener('focus', () => void refreshRobotConfigs());
		cloudProjectsStore.subscribe(() => void refreshRobotConfigs());
	}
}

async function saveProjects(projects: readonly RobotProject[], models: [string, ArrayBuffer][] = []): Promise<void> {
	const kept = new Set(projects.map((project) => project.copy?.id));
	const removed = new Set(
		getRobotProjects().flatMap(({ copy }) =>
			copy && !kept.has(copy.id) ? [...copy.models.keys()].map((path) => modelKey(copy, path)) : [],
		),
	);
	await setMany([[storageKey, projects], ...models]);
	if (removed.size > 0) {
		await delMany([...removed]);
	}
	await loadProjects();
}

/** The folders of the projects, each with its robots' projects, see `foldersStore`. Load them first, ex. with `refreshRobotConfigs()`. */
export function getRobotProjectFolders(): readonly ProjectFolder[] {
	return foldersStore.get() ?? [];
}

/** Projects already loaded by the 3D widget, read when its legend menu opens. */
export function getRobotProjects(): readonly RobotProject[] {
	return projectsStore.get() ?? [];
}

/** The robot picked last on this device, see `getLastRobot()` */
export const useLastRobot = (): string | undefined => useSelector(lastRobotStore, getLastRobot);

/** The projects the user added, `undefined` while they load */
export function useRobotProjects(): readonly RobotProject[] | undefined {
	useEffect(watchRobotProjects, []);
	return useSelector(projectsStore);
}

/** The folders of the projects the user added, each with its robots' projects, `undefined` while they load */
export function useRobotProjectFolders(): readonly ProjectFolder[] | undefined {
	useEffect(watchRobotProjects, []);
	return useSelector(foldersStore);
}

/**
 * A project by its robot's name, `null` if there's none, or `undefined` while projects load. `cloud` finds the team's
 * Cloud project with it, even when an added project's robot with the same name is used instead.
 */
export function useRobotProject(name: string, cloud = false): RobotProject | null | undefined {
	useEffect(watchRobotProjects, []);
	const projects = useSelector(projectsStore);
	const folders = useSelector(foldersStore);
	if (cloud) {
		return folders && (folders.flat().find((project) => project.cloud !== undefined && project.name === name) ?? null);
	}
	return projects && (projects.find((project) => project.name === name) ?? null);
}

/** The config of a project's robot, `undefined` when its project's config doesn't have it anymore */
export async function readRobotConfig(project: RobotProject): Promise<RobotConfig | undefined> {
	if (project.mirrored) {
		return project.mirrored.readConfig();
	}
	const { readRobotConfigs } = await import('@/three/robot-config');
	return (await readRobotConfigs(projectFileReader(project))).find(({ name }) => name === project.name);
}

/** Dimensions by project, read from its config without loading its models, a project added again reads them again */
const dimensionsByProject = new WeakMap<RobotProject, Promise<RobotDimensions>>();

function dimensionsOf(project: RobotProject): Promise<RobotDimensions> {
	let promise = dimensionsByProject.get(project);
	if (promise === undefined) {
		promise = readRobotConfig(project)
			.then((config) => config?.dimensions ?? defaultRobotDimensions)
			.catch(() => {
				// The widgets drawing the robot say why its config can't be read, it's read again next time
				dimensionsByProject.delete(project);
				return defaultRobotDimensions;
			});
		dimensionsByProject.set(project, promise);
	}
	return promise;
}

/**
 * The dimensions of a robot by its name, or the default dimensions for the swerve drivebase, a robot that isn't added,
 * or one whose config can't be read
 */
export function useRobotDimensions(name: string): RobotDimensions {
	const project = useRobotProject(name === widgetOptions.robot.robot.default ? '' : name);
	const [result, setResult] = useState<{ project: RobotProject; dimensions: RobotDimensions }>();
	useEffect(() => {
		if (!project) {
			return undefined;
		}
		let cancelled = false;
		void dimensionsOf(project).then((dimensions) => {
			if (!cancelled) {
				setResult({ project, dimensions });
			}
			return undefined;
		});
		return () => {
			cancelled = true;
		};
	}, [project]);
	return project && result?.project === project ? result.dimensions : defaultRobotDimensions;
}

export const supportsProjectFolders =
	STUDIO_DESKTOP || (typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function');

export const cantAddRobotProjects = embedded
	? 'Not available here'
	: supportsProjectFolders ||
		  (typeof HTMLInputElement !== 'undefined' && 'webkitdirectory' in HTMLInputElement.prototype)
		? undefined
		: "This browser can't select folders";

/** The web app lost access to a project's folder, ex. after reloading, and needs the user to allow it again */
export class ProjectAccessError extends Error {}

async function handleFile(folder: FileSystemDirectoryHandle, path: string): Promise<File | undefined> {
	const segments = path.split(/[/\\]/u);
	const name = segments.pop()!;
	try {
		let current = folder;
		for (const segment of segments) {
			// oxlint-disable-next-line no-await-in-loop -- Each folder is found inside the one before it
			current = await current.getDirectoryHandle(segment);
		}
		return await (await current.getFileHandle(name)).getFile();
	} catch (error) {
		if (error instanceof DOMException && error.name === 'NotFoundError') {
			return undefined;
		}
		throw error;
	}
}

/** Changes when a file in a project's folder does, without reading it, `undefined` when it doesn't exist */
async function fileVersion({ path, handle }: RobotProject, file: string): Promise<string | undefined> {
	if (STUDIO_DESKTOP && path !== undefined) {
		return invoke<string>('file_version', { path: `${path}/${file}` }).catch(() => undefined);
	}
	// A path the browser doesn't allow only keeps its own robot from loading
	const found = handle && (await handleFile(handle, file).catch(() => undefined));
	return found && `${found.size} ${found.lastModified}`;
}

export function projectFileReader(project: RobotProject): ReadProjectFile {
	const { path, handle, cloud, copy, mirrored } = project;
	if (mirrored) {
		return mirrored.readFile;
	}
	if (copy) {
		return (file) => readCopy(copy, file);
	}
	if (cloud !== undefined) {
		return cloudFileReader(cloud);
	}
	if (STUDIO_DESKTOP && path !== undefined) {
		return async (file) => {
			try {
				return await invoke<ArrayBuffer>('read_file', { path: `${path}/${file}` });
			} catch {
				return undefined;
			}
		};
	}
	if (handle === undefined) {
		return () => Promise.resolve(undefined);
	}
	return async (file) => {
		if ((await handle.queryPermission({ mode: 'read' })) !== 'granted') {
			throw new ProjectAccessError(`DogLog Studio needs access to ${project.name}'s folder again`);
		}
		return (await handleFile(handle, file))?.arrayBuffer();
	};
}

/** Lists the folders in a project's folders, see `findAdvantageScopeRobots()` */
function projectFolderLister({ path, handle, copy }: Omit<RobotProject, 'name'>): ListProjectFolders {
	if (copy) {
		return (folder) => {
			const prefix = folder === '' ? '' : `${folder}/`;
			const names = new Set<string>();
			for (const file of copy.files.keys()) {
				if (file.startsWith(prefix)) {
					const [child, rest] = file.slice(prefix.length).split('/');
					if (child !== undefined && rest !== undefined) {
						names.add(child);
					}
				}
			}
			return Promise.resolve([...names]);
		};
	}
	if (STUDIO_DESKTOP && path !== undefined) {
		return (folder) =>
			invoke<string[]>('subfolders', { path: folder === '' ? path : `${path}/${folder}` }).catch(() => []);
	}
	return async (folder) => {
		const names: string[] = [];
		try {
			let current = handle;
			for (const segment of folder === '' ? [] : folder.split('/')) {
				// oxlint-disable-next-line no-await-in-loop -- Each folder is found inside the one before it
				current = await current?.getDirectoryHandle(segment);
			}
			for await (const child of current?.values() ?? []) {
				if (child instanceof FileSystemDirectoryHandle) {
					names.push(child.name);
				}
			}
		} catch {
			// Folders that can't be read have no robots
		}
		return names;
	};
}

/** The name of a project's folder, ex. `robot-2026` */
export function folderName({ path, handle, cloud, copy }: Omit<RobotProject, 'name'>): string {
	return (
		copy?.folder ?? cloud?.folder ?? path?.split(/[/\\]/u).findLast((segment) => segment !== '') ?? handle?.name ?? ''
	);
}

/** Ask to read a project's folder again and refresh its robots, call it from a click */
export async function allowProjectAccess(project: RobotProject): Promise<boolean> {
	const allowed = (await project.handle?.requestPermission({ mode: 'read' })) === 'granted';
	if (allowed) {
		await refreshRobotConfigs();
	}
	return allowed;
}

/** Whether a file is a robot project's config, see `readRobotConfigs()` */
export function isRobotConfig(path: string): boolean {
	const name = path.split(/[/\\]/u).at(-1);
	return name === 'doglog.jsonc' || name === 'doglog.json';
}

/**
 * Whether a dropped folder with these files is a robot project: it has a `doglog.jsonc` or `doglog.json`, or an
 * AdvantageScope robot's `config.json` and `model.glb`, since a `config.json` alone could be anything
 */
export function isRobotProjectFolder(files: readonly string[]): boolean {
	const names = new Set(files.map((path) => path.split(/[/\\]/u).at(-1)));
	return files.some((path) => isRobotConfig(path)) || (names.has('config.json') && names.has('model.glb'));
}

/** Say to drop a project's folder instead of its config file, the web app can't read the folder of a dropped file */
export function showDroppedConfigError(name: string): void {
	toastManager.add({
		type: 'error',
		title: "Drop the robot project's folder instead",
		description: (
			<>
				{"Studio needs the whole folder to read the robot's models, not just "}
				<Code size="inherit">{name}</Code>.
			</>
		),
	});
}

/** Say why a project couldn't be added, offering to read its folder again, ex. after fixing its config */
function showAddError(error: unknown, project?: Omit<RobotProject, 'name'>): void {
	toastManager.add({
		type: 'error',
		title: "Couldn't add the project",
		description: isValidElement(error) ? error : error instanceof Error ? error.message : String(error),
		actionProps: project && {
			children: 'Try again',
			onClick: () => (project.copy ? void addRobotProject() : void addProjectFolderWithToast(project)),
		},
	});
}

/** Create a project's `doglog.jsonc` without replacing one, the web app asks to change the folder, so call it from a click */
async function createRobotConfig(
	{ path, handle }: Omit<RobotProject, 'name'>,
	contents: string,
): Promise<ReactElement | undefined> {
	if (STUDIO_DESKTOP && path !== undefined) {
		await invoke('create_robot_config', { folder: path, contents });
		return undefined;
	}
	if ((await handle?.requestPermission({ mode: 'readwrite' })) !== 'granted') {
		return (
			<>
				Studio needs to be allowed to change the folder to create <Code size="inherit">doglog.jsonc</Code>
			</>
		);
	}
	const exists = await handle!.getFileHandle('doglog.jsonc').then(
		() => true,
		() => false,
	);
	if (exists) {
		return (
			<>
				The folder already has a <Code size="inherit">doglog.jsonc</Code>
			</>
		);
	}
	const writable = await (await handle!.getFileHandle('doglog.jsonc', { create: true })).createWritable();
	await writable.write(contents);
	await writable.close();
	return undefined;
}

export async function latestProjectCopy(project: RobotProject): Promise<RobotProject> {
	const { copy } = project;
	if (!copy) {
		return project;
	}
	const saved = await get<RobotProject[]>(storageKey);
	const latest = saved?.find((other) => other.copy?.id === copy.id);
	if (!latest) {
		throw new Error('This project was removed. Open the project again.');
	}
	return latest;
}

export async function saveProjectCopy(copy: ProjectCopy, file: string, text: string): Promise<ProjectCopy> {
	const files = new Map([...copy.files, [file, new TextEncoder().encode(text).buffer] as const]);
	const updated = { ...copy, revision: createId(), files };
	await addProjectFolder({ copy: updated }, false);
	return updated;
}

/** Replace a project's config file, the web app asks to change the folder, so call it from a click */
export async function writeRobotConfig(
	{ path, handle, cloud }: RobotProject,
	file: 'doglog.jsonc' | 'doglog.json',
	contents: string,
): Promise<void> {
	if (cloud !== undefined) {
		const { saveCloudConfig } = await import('@/cloud/cloud-robot-projects');
		await saveCloudConfig(cloud, contents);
		return;
	}
	if (STUDIO_DESKTOP && path !== undefined) {
		await invoke('write_robot_config', { folder: path, file, contents });
		return;
	}
	if ((await handle?.requestPermission({ mode: 'readwrite' })) !== 'granted') {
		throw new Error(`Studio needs to be allowed to change the folder to save ${file}`);
	}
	const writable = await (await handle!.getFileHandle(file)).createWritable();
	await writable.write(contents);
	await writable.close();
}

/**
 * Write a model into a project's folder, creating the folders it's in, ex. a Cloud project's model saved to the folder.
 * The web app asks to change the folder, so call it from a click.
 */
export async function writeProjectModel(
	{ path, handle }: RobotProject,
	file: string,
	bytes: ArrayBuffer,
): Promise<void> {
	if (STUDIO_DESKTOP && path !== undefined) {
		await invoke('write_project_model', new Uint8Array(bytes), {
			headers: { 'doglog-folder': encodeURIComponent(path), 'doglog-file': encodeURIComponent(file) },
		});
		return;
	}
	if ((await handle?.requestPermission({ mode: 'readwrite' })) !== 'granted') {
		throw new Error(`Studio needs to be allowed to change the folder to save ${file}`);
	}
	const segments = file.split('/');
	const name = segments.pop()!;
	let folder = handle!;
	for (const segment of segments) {
		// oxlint-disable-next-line no-await-in-loop -- Each folder is found inside the one before it
		folder = await folder.getDirectoryHandle(segment, { create: true });
	}
	const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
	await writable.write(bytes);
	await writable.close();
}

/**
 * Offer to create a `doglog.jsonc` for a project folder without one, from the AdvantageScope robots in its folders, or
 * with one robot without a model for robot code, then add the project and call `onAdded`. Returns whether it offered.
 */
export async function offerRobotConfig(project: Omit<RobotProject, 'name'>, onAdded?: () => void): Promise<boolean> {
	const { doglogConfigFromAdvantageScope, findAdvantageScopeRobots, starterDoglogConfig } =
		await import('@/three/robot-config');
	const read = projectFileReader({ name: '', ...project });
	const robots = await findAdvantageScopeRobots(read, projectFolderLister(project));
	let contents: string;
	let source: string;
	if (robots.length > 0) {
		contents = doglogConfigFromAdvantageScope(robots);
		source = ' config from your AdvantageScope project';
	} else if ((await read('build.gradle')) === undefined) {
		return false;
	} else {
		const name = folderName(project);
		contents = starterDoglogConfig(name);
		source = ` config with one robot, ${name}, drawn as a drivebase until it has a model`;
	}
	const create = async () => {
		try {
			if (project.copy) {
				project.copy.files.set('doglog.jsonc', new TextEncoder().encode(contents).buffer);
			} else {
				const problem = await createRobotConfig(project, contents);
				if (problem) {
					showAddError(problem, project);
					return;
				}
			}
			const names = await addProjectFolder(project, true, onAdded);
			if (!names) {
				return;
			}
			toastManager.add({
				type: 'success',
				title: (
					<>
						Created <Code size="inherit">doglog.jsonc</Code>
						{project.copy ? ' in the browser copy' : ' and added the project'}
					</>
				),
				description: names.join(', '),
			});
		} catch (error) {
			showAddError(error, project);
		}
	};
	toastManager.add({
		title: (
			<>
				Generate <Code size="inherit">doglog.jsonc</Code>?
			</>
		),
		description: (
			<>
				Create a <Code size="inherit">doglog.jsonc</Code>
				{source}
				{project.copy && '. Studio saves the config in this browser.'}
			</>
		),
		actionProps: { children: 'Create', onClick: () => void create() },
		timeout: 0,
	});
	return true;
}

/**
 * Replace the folder's robots and any robots with matching names. Returns their names, or `undefined` while
 * waiting for the user to create a config or confirm replacement. Calls `onAdded` once the project is saved.
 */
export async function addProjectFolder(
	project: Omit<RobotProject, 'name'>,
	remember = true,
	onAdded?: () => void,
	confirmed: ReadonlySet<string> = new Set(),
): Promise<string[] | undefined> {
	const { RobotConfigError, readRobotConfigs } = await import('@/three/robot-config');
	let configs;
	try {
		configs = await readRobotConfigs(projectFileReader({ name: '', ...project }));
	} catch (error) {
		if (error instanceof RobotConfigError && error.missing && (await offerRobotConfig(project, onAdded))) {
			return undefined;
		}
		throw error;
	}
	const names = configs.map(({ name }) => name);
	const saved = (await get<RobotProject[]>(storageKey)) ?? [];
	const incoming = new Set(names);
	let others = await savedProjectsWithout(saved, { name: '', ...project }, incoming);
	if (project.copy && remember) {
		const folder = project.copy.folder;
		const replaced = saved.filter((other) => other.copy !== undefined && incoming.has(other.name));
		const revisions = replaced.flatMap((other) => other.copy?.revision ?? []);
		if (revisions.some((revision) => !confirmed.has(revision))) {
			toastManager.add({
				title: `Replace the browser copy of ${folder}?`,
				description: 'Download any edits you want to keep from Settings before replacing the copy.',
				timeout: 0,
				actionProps: {
					children: 'Replace',
					onClick: () => void addProjectFolderWithToast(project, onAdded, new Set(revisions)),
				},
			});
			return undefined;
		}
		const ids = new Set(replaced.filter((other) => other.copy?.folder === folder).map((other) => other.copy?.id));
		others = others.filter((other) => !ids.has(other.copy?.id));
	}
	// Copies have revision IDs. Remove other projects first so reloading creates new objects and refreshes models.
	if (!project.copy) {
		await saveProjects(others);
	}
	await saveProjects(
		[...others, ...names.map((name) => ({ name, ...project }))],
		project.copy ? await separateModels(project.copy) : [],
	);
	if (remember) {
		rememberRobot(names[0]!);
	}
	await refreshRobotConfigs();
	onAdded?.();
	return names;
}

/** Add a project's folder again after its config changed, ex. renaming a robot, so robots reload with the changes */
export async function reloadProjectFolder({ path, handle, cloud }: RobotProject): Promise<void> {
	if (cloud !== undefined) {
		// Saving put the new config in `cloudProjectsStore`, which reads the robots again
		await refreshRobotConfigs();
		return;
	}
	await addProjectFolder(path === undefined ? { handle } : { path }, false);
}

/** The `.glb` models in a project's folder and the folders a few levels into it, by their paths in the folder */
export async function listModelFiles(project: RobotProject): Promise<string[]> {
	if (project.copy) {
		return [...project.copy.models.keys()].toSorted();
	}
	if (project.cloud !== undefined) {
		return latestCloudProject(project.cloud)
			.models.map(({ path }) => path)
			.toSorted();
	}
	const lister = projectFolderLister(project);
	const filesIn = async (folder: string): Promise<string[]> => {
		if (STUDIO_DESKTOP && project.path !== undefined) {
			const full = folder === '' ? project.path : `${project.path}/${folder}`;
			const files = await invoke<string[]>('folder_files', { path: full }).catch((): string[] => []);
			return files.map((file) => file.split(/[/\\]/u).at(-1)!);
		}
		const names: string[] = [];
		try {
			let current = project.handle;
			for (const segment of folder === '' ? [] : folder.split('/')) {
				// oxlint-disable-next-line no-await-in-loop -- Each folder is found inside the one before it
				current = await current?.getDirectoryHandle(segment);
			}
			for await (const child of current?.values() ?? []) {
				if (child instanceof FileSystemFileHandle) {
					names.push(child.name);
				}
			}
		} catch {
			// Folders that can't be read have no models
		}
		return names;
	};
	const visit = async (folder: string, depth: number): Promise<string[]> => {
		const prefix = folder === '' ? '' : `${folder}/`;
		const [files, folders] = await Promise.all([filesIn(folder), depth < 4 ? lister(folder) : Promise.resolve([])]);
		const nested = await Promise.all(
			folders.filter((name) => projectDirectory(name)).map((name) => visit(`${prefix}${name}`, depth + 1)),
		);
		return [
			...files.filter((name) => name.toLowerCase().endsWith('.glb')).map((name) => `${prefix}${name}`),
			...nested.flat(),
		];
	};
	return (await visit('', 0)).toSorted();
}

/**
 * Returns the first robot's name if added immediately. Only desktop projects have a path for `onAdded`.
 */
export async function addRobotProject(onAdded?: (path: string | undefined) => void): Promise<string | undefined> {
	let project: Omit<RobotProject, 'name'> | undefined;
	try {
		if (STUDIO_DESKTOP) {
			const path = await openDialog({ directory: true, title: 'Add a robot project' });
			if (path === null) {
				return undefined;
			}
			project = { path };
		} else if (supportsProjectFolders) {
			project = { handle: await window.showDirectoryPicker!({ mode: 'read' }) };
		} else {
			const copy = await pickProjectCopy();
			if (!copy) {
				return undefined;
			}
			project = { copy };
		}
		const added = project;
		return (await addProjectFolder(project, true, onAdded && (() => onAdded(added.path))))?.[0];
	} catch (error) {
		if (!(error instanceof DOMException && error.name === 'AbortError')) {
			showAddError(error, project);
		}
		return undefined;
	}
}

/**
 * Add a project folder dropped on the window, by its path on desktop or its handle on the web, with a toast either way.
 * Browsers without handles give us a directory entry to copy.
 */
export async function addDroppedRobotProject(
	project: Omit<RobotProject, 'name'> | FileSystemDirectoryEntry,
): Promise<void> {
	if ('createReader' in project) {
		try {
			await addProjectFolderWithToast({ copy: await droppedProjectCopy(project) });
		} catch (error) {
			showAddError(error);
		}
		return;
	}
	await addProjectFolderWithToast(project);
}

/** Add a project folder with a toast either way, see `addProjectFolder()` */
async function addProjectFolderWithToast(
	project: Omit<RobotProject, 'name'>,
	onAdded?: () => void,
	confirmed?: ReadonlySet<string>,
): Promise<void> {
	try {
		const names = await addProjectFolder(project, true, onAdded, confirmed);
		if (names !== undefined) {
			toastManager.add({ type: 'success', title: 'Added a robot project', description: names.join(', ') });
		}
	} catch (error) {
		showAddError(error, project);
	}
}

/** Remove the project of the robot named `name`, with all its robots */
export async function removeRobotProject(name: string): Promise<void> {
	const project = getRobotProjects().find((other) => other.name === name);
	// Cloud projects are removed from Cloud instead, see `removeCloudProject()`
	if (project !== undefined && project.cloud === undefined) {
		const kept = await savedProjectsWithout((await get<RobotProject[]>(storageKey)) ?? [], project);
		await saveProjects(kept);
		if (!kept.some((other) => other.name === lastRobotStore.get())) {
			lastRobotStore.set('');
		}
		await refreshRobotConfigs();
	}
}
