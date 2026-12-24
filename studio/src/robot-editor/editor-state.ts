import { type DeviceRow, validateDevices } from './devices';
// The Robot editor's robots while they're edited, with undo, and saving them to the project's config
import { createAtom } from '@tanstack/store';
import { type ParseError, parse } from 'jsonc-parser';
import * as z from 'zod';
import { createId } from '@doglog/dashboards/lib/random-id';
import type { ScreenBox } from '@/robot-editor/box-hits';
import { type ConfigFile, type DraftRobot, editConfig, loadPrettier } from '@/robot-editor/config-edits';
import { sweptAxes } from '@/robot-editor/motion';
import { draftConfig, latestCloudProject } from '@/three/cloud-robots';
import { projectSchema, type RobotJson } from '@doglog/dashboards/three/project-schema';
import {
	saveProjectCopy,
	latestProjectCopy,
	projectFileReader,
	reloadProjectFolder,
	type RobotProject,
	writeRobotConfig,
} from '@/three/robot-projects';

export type EditorSession = {
	readonly project: RobotProject;
	readonly file: ConfigFile;
	/** The file's text as it was read, or last saved */
	readonly text: string;
	/** The robots in `text` */
	readonly saved: readonly DraftRobot[];
	readonly past: readonly (readonly DraftRobot[])[];
	readonly draft: readonly DraftRobot[];
	readonly future: readonly (readonly DraftRobot[])[];
	/** The key of the robot being edited */
	readonly robot: string;
	/** A robot whose model was just picked, whose mount is guessed once its model loads, see `guessMount()` */
	readonly orient?: string | undefined;
};

export const sessionAtom = createAtom<EditorSession | undefined>(undefined);

/** The nodes selected in the model, and the part they're the nodes of, or the part picked in the inspector */
export type Selection = { readonly nodes: readonly number[]; readonly part: string | undefined };
export const selectionAtom = createAtom<Selection>({ nodes: [], part: undefined });
/** The node a click on the robot would select, see `pickedNode()` */
export const hoverAtom = createAtom<number | undefined>(undefined);
/**
 * What dragging over the 3D view does: orbit, draw a box to select nodes in, or move or rotate the model or the selected
 * part's pivot with a gizmo. Clicking selects with each of them.
 */
export type Tool = 'select' | 'box' | 'translate' | 'rotate';
export const toolAtom = createAtom<Tool>('select');
/** Asks the inspector to focus the new part's name field, ex. from "Make part…" in a node menu, cleared once it's focused */
export const namePartAtom = createAtom(false);
/** The nodes the 3D view's menu acts on, from the last right-click on the robot, `undefined` when it missed the robot */
export const menuNodesAtom = createAtom<readonly number[] | undefined>(undefined);
/** The part whose pivot moves to the next point clicked on the robot, see "Snap to point" */
export const snapAtom = createAtom<string | undefined>(undefined);
/** Whether the parts are moving through their limits, see `sweptPoses()`, until none has limits to move between */
export const playingAtom = createAtom(false);
/**
 * The box being dragged with Box select, in pixels from the 3D view's corner, `crossing` when it's dragged right to left,
 * which selects what it touches
 */
export const boxAtom = createAtom<(ScreenBox & { crossing: boolean }) | undefined>(undefined);

const decoder = new TextDecoder();
const writtenRobots = z.object({ robots: z.array(z.custom<RobotJson>()) });

async function readConfig(project: RobotProject): Promise<{ file: ConfigFile; text: string } | undefined> {
	const read = projectFileReader(project);
	for (const file of ['doglog.jsonc', 'doglog.json'] as const) {
		// oxlint-disable-next-line no-await-in-loop -- `doglog.jsonc` is used when both are present
		const contents = await read(file);
		if (contents !== undefined) {
			return { file, text: decoder.decode(contents) };
		}
	}
	return undefined;
}

function robotsIn(text: string): RobotJson[] {
	const errors: ParseError[] = [];
	const json: unknown = parse(text, errors, { allowTrailingComma: true });
	if (errors.length > 0 || !projectSchema.safeParse(json).success) {
		throw new Error("The project's config isn't valid, fix it before editing its robots");
	}
	// As written, not as the schema transforms it, ex. a square robot's `dimensions` stay one number
	return writtenRobots.parse(json).robots;
}

/** Start editing a project's robot, throws when its config can't be read */
export async function openEditor(project: RobotProject): Promise<void> {
	// Saving formats with it, so it's ready before a save needs it
	void loadPrettier();
	const draft = project.cloud && latestCloudProject(project.cloud);
	if (draft?.revision === 0) {
		// A Cloud robot set up from a model, which saving creates, see `CloudDraft`
		const key = createId();
		const robot = { key, json: { name: project.name, model: draft.models[0]?.path } };
		sessionAtom.set({
			project,
			file: draft.file,
			text: draftConfig,
			saved: [],
			past: [],
			draft: [robot],
			future: [],
			robot: key,
			orient: draft.models.length > 0 ? key : undefined,
		});
	} else {
		const config = await readConfig(project);
		if (config === undefined) {
			throw new Error(`${project.name}'s project doesn't have a doglog.jsonc to edit`);
		}
		const saved = robotsIn(config.text).map((json) => ({ key: createId(), json }));
		sessionAtom.set({
			project,
			...config,
			saved,
			past: [],
			draft: saved,
			future: [],
			robot: saved.find(({ json }) => json.name === project.name)?.key ?? saved[0]!.key,
		});
	}
	selectionAtom.set({ nodes: [], part: undefined });
	hoverAtom.set(undefined);
	snapAtom.set(undefined);
	playingAtom.set(false);
}

export function closeEditor(): void {
	sessionAtom.set(undefined);
}

/** The robot being edited, or the first when it was removed, ex. by undoing adding it */
export function editedRobot(session: EditorSession): DraftRobot {
	return session.draft.find(({ key }) => key === session.robot) ?? session.draft[0]!;
}

/** Stop the motion preview once the edited robot has nothing left to move, see `sweptAxes()` */
function stopWhenStill(): void {
	const session = sessionAtom.get();
	const parts = session ? Object.values(editedRobot(session).json.parts ?? {}) : [];
	if (!parts.some((part) => sweptAxes(part).length > 0)) {
		playingAtom.set(false);
	}
}

function change(draft: readonly DraftRobot[]): void {
	const session = sessionAtom.get()!;
	sessionAtom.set({ ...session, past: [...session.past, session.draft], draft, future: [] });
	stopWhenStill();
}

/** Change the edited robot, as a step that can be undone */
export function editRobot(update: (robot: RobotJson) => RobotJson): void {
	const session = sessionAtom.get()!;
	const { key } = editedRobot(session);
	change(
		session.draft.map((robot) => (robot.key === key ? { key, rows: robot.rows, json: update(robot.json) } : robot)),
	);
}

export function editDevices(rows: readonly DeviceRow[], amend = false) {
	const session = sessionAtom.get()!;
	const robot = editedRobot(session);
	const { devices } = validateDevices(rows);
	const draft = session.draft.map((item) =>
		item === robot ? { ...robot, rows, json: { ...robot.json, devices } } : item,
	);
	if (amend) {
		sessionAtom.set({ ...session, draft });
	} else {
		change(draft);
	}
}

export function invalidDevices(session: EditorSession | undefined) {
	return (
		session?.draft.some((robot) => robot.rows !== undefined && validateDevices(robot.rows).errors.size > 0) ?? false
	);
}

export function selectRobot(key: string): void {
	sessionAtom.set({ ...sessionAtom.get()!, robot: key });
	selectionAtom.set({ nodes: [], part: undefined });
	hoverAtom.set(undefined);
	snapAtom.set(undefined);
	playingAtom.set(false);
}

/** Change the edited robot as part of the last step, ex. guessing a new robot's mount once its model loads */
export function amendRobot(update: (robot: RobotJson) => RobotJson): void {
	const session = sessionAtom.get()!;
	const { key } = editedRobot(session);
	sessionAtom.set({
		...session,
		draft: session.draft.map((robot) =>
			robot.key === key ? { key, rows: robot.rows, json: update(robot.json) } : robot,
		),
		orient: undefined,
	});
}

/** Add a robot with a model, whose mount is guessed once the model loads */
export function addRobot(name: string, model?: string): void {
	const key = createId();
	change([...sessionAtom.get()!.draft, { key, json: { name, model } }]);
	selectRobot(key);
	sessionAtom.set({ ...sessionAtom.get()!, orient: model === undefined ? undefined : key });
}

/** Pick another model for the edited robot, guessing its mount again once it loads */
export function changeModel(model: string): void {
	const session = sessionAtom.get()!;
	editRobot((json) => ({ ...json, model, mount: undefined }));
	sessionAtom.set({ ...sessionAtom.get()!, orient: editedRobot(session).key });
}

export function deleteRobot(): void {
	const session = sessionAtom.get()!;
	const { key } = editedRobot(session);
	change(session.draft.filter((robot) => robot.key !== key));
	selectRobot(sessionAtom.get()!.draft[0]!.key);
}

export function undo(): void {
	const session = sessionAtom.get();
	const previous = session?.past.at(-1);
	if (session && previous) {
		sessionAtom.set({
			...session,
			past: session.past.slice(0, -1),
			draft: previous,
			future: [session.draft, ...session.future],
		});
		stopWhenStill();
	}
}

export function redo(): void {
	const session = sessionAtom.get();
	const [next, ...rest] = session?.future ?? [];
	if (session && next) {
		sessionAtom.set({
			...session,
			past: [...session.past, session.draft],
			draft: next,
			future: rest,
		});
		stopWhenStill();
	}
}

export function hasUnsavedChanges(session: EditorSession | undefined): boolean {
	return (
		session !== undefined &&
		(invalidDevices(session) ||
			JSON.stringify(session.draft.map((robot) => robot.json)) !==
				JSON.stringify(session.saved.map((robot) => robot.json)))
	);
}

/**
 * Write the draft to the project's config in place. Returns `false` without saving when the file changed since it was
 * read, unless `replace` is set. Call it from a click, the web app asks to change the folder.
 */
export async function saveEditor(replace = false): Promise<boolean> {
	const session = sessionAtom.get()!;
	if (invalidDevices(session)) {
		throw new Error('Fix device errors before saving');
	}
	const project = await latestProjectCopy(session.project);
	const current = await readConfig(project);
	if (!replace && current?.text !== session.text) {
		return false;
	}
	// Replacing changes made outside the editor keeps their comments and formatting where the draft is the same
	const base = current?.text ?? session.text;
	const saved =
		base === session.text
			? session.saved
			: robotsIn(base).map((json, index) => ({
					key: session.saved[index]?.key ?? createId(),
					json,
				}));
	const text = await editConfig(base, saved, session.draft, session.file);
	if (project.copy) {
		const updated = await saveProjectCopy(project.copy, session.file, text);
		sessionAtom.set({ ...sessionAtom.get()!, project: { ...project, copy: updated }, text, saved: session.draft });
		return true;
	}
	await writeRobotConfig(session.project, session.file, text);
	sessionAtom.set({ ...sessionAtom.get()!, text, saved: session.draft });
	// Robots renamed, added, or deleted are saved as the project's robots, and widgets load the changes
	await reloadProjectFolder(session.project);
	return true;
}
