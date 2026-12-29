import * as z from 'zod';
import {
	cachedModelsStore,
	cantReachModels,
	type CloudProject,
	cloudProjectDataSchema,
	cloudProjectsStore,
} from '@/three/cloud-robots';

/** Only project and robot names are needed in native Settings. */
export function robotProjectRows(settingsTeamId: string | undefined) {
	const saved = cloudProjectsStore.get();
	if (!saved || saved.teamId !== settingsTeamId) {
		return [];
	}
	return saved.projects.flatMap(({ projectId, folder, robots }) =>
		robots.length > 0 ? [{ id: projectId, name: folder, robots }] : [],
	);
}

const cloudRobotsSchema = z.object({
	teamId: z.string(),
	projects: z.array(
		cloudProjectDataSchema.extend({
			projectId: z.string(),
			revision: z.number(),
			robots: z.array(z.string()),
			modelsNote: z.string().optional(),
			/** How many of its models are on the device, so its robots load again after more download */
			downloaded: z.number(),
		}),
	),
});

/**
 * The team's Cloud robots for the native app to pass to its widgets, as JSON, `null` without a team. Widgets read models
 * the Cloud window downloaded from the cache both windows share, and never get the storage's credentials.
 */
export function cloudRobots(settingsTeamId: string | undefined): string | null {
	const saved = cloudProjectsStore.get();
	const cached = cachedModelsStore.get();
	if (!saved || !cached || saved.teamId !== settingsTeamId) {
		return null;
	}
	const modelsNote = cantReachModels();
	const robots: z.input<typeof cloudRobotsSchema> = {
		teamId: saved.teamId,
		projects: saved.projects.map((project) => ({
			projectId: project.projectId,
			revision: project.revision,
			folder: project.folder,
			file: project.file,
			config: project.config,
			models: project.models,
			robots: [...project.robots],
			modelsNote,
			downloaded: project.models.filter((model) => cached.has(model.sha256)).length,
		})),
	};
	return JSON.stringify(robots);
}

let shown: string | null = null;
let shownProjects = new Map<string, CloudProject>();

/** Use the Cloud robots from `cloudRobots()` in this window's widgets, or none */
export function showCloudRobots(json: string | null = null): void {
	if (json === shown) {
		return;
	}
	const next = json === null ? undefined : cloudRobotsSchema.parse(JSON.parse(json));
	shown = json;
	const previous = shownProjects;
	shownProjects = new Map();
	for (const project of next?.projects ?? []) {
		// Unchanged projects keep their objects, so their robots aren't loaded again
		const key = JSON.stringify(project);
		shownProjects.set(key, previous.get(key) ?? project);
	}
	cloudProjectsStore.set(next && { teamId: next.teamId, projects: [...shownProjects.values()] });
}
