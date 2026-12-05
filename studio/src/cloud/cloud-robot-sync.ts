// Keeps the team's Cloud robot projects on this device up to date with Cloud's, see the cloud-robot-projects spec.
// Sharing and saving them is in `./cloud-robot-projects`, loaded when they're used.
import type { ConvexReactClient } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import {
	type CloudProject,
	cloudProject,
	cloudProjectDataSchema,
	cloudProjectsStore,
	setCloudProjects,
} from '@/three/cloud-robots';
import { api } from '../../../cloud/convex/_generated/api.js';
import type { CloudSession } from './session';
import type { TeamCodec } from './team-secret';

const decoder = new TextDecoder();

/** What a project's data is encoded as, so it can't be passed off as something else, see `TeamCodec` */
export function projectPurpose(projectId: string): string {
	return `robot-project:${projectId}`;
}

type Listed = NonNullable<FunctionReturnType<typeof api.robotProjects.list>>;
type Stored = NonNullable<FunctionReturnType<typeof api.robotProjects.get>>;

async function decodeProject(codec: TeamCodec, projectId: string, stored: Stored): Promise<CloudProject> {
	const bytes = await codec.decode(projectPurpose(projectId), stored);
	return cloudProject(projectId, stored.revision, cloudProjectDataSchema.parse(JSON.parse(decoder.decode(bytes))));
}

export function teamProjects(teamId: string): readonly CloudProject[] {
	const saved = cloudProjectsStore.get();
	return saved?.teamId === teamId ? saved.projects : [];
}

/** The listed projects, reading only the ones that changed since this device last read them */
async function readProjects(
	client: ConvexReactClient,
	codec: TeamCodec,
	teamId: string,
	listed: Listed,
): Promise<CloudProject[]> {
	const known = new Map(teamProjects(teamId).map((project) => [project.projectId, project]));
	const projects = await Promise.all(
		listed.map(async ({ projectId, revision }) => {
			const existing = known.get(projectId);
			if (existing?.revision === revision) {
				return existing;
			}
			const stored = await client.query(api.robotProjects.get, { projectId });
			// A project this device can't read keeps the copy it has
			return stored ? decodeProject(codec, projectId, stored).catch(() => existing) : undefined;
		}),
	);
	return projects.filter((project) => project !== undefined);
}

/** Keep the team's Cloud projects on this device up to date with Cloud's until the returned function is called */
export function startCloudRobotSync(client: ConvexReactClient, session: CloudSession, codec: TeamCodec): () => void {
	let stopped = false;
	let latest = 0;
	const watch = client.watchQuery(api.robotProjects.list, {});
	const handle = () => {
		let listed: Listed | null | undefined;
		try {
			listed = watch.localQueryResult();
		} catch {
			return;
		}
		if (!listed) {
			return;
		}
		latest += 1;
		const run = latest;
		readProjects(client, codec, session.teamId, listed)
			.then((projects) => {
				if (!stopped && run === latest) {
					setCloudProjects(session.teamId, projects);
				}
				return undefined;
			})
			.catch(() => {
				// Read again on the next change
			});
	};
	const unsubscribe = watch.onUpdate(handle);
	handle();
	return () => {
		stopped = true;
		unsubscribe();
	};
}
