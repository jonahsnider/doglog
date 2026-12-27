import * as z from 'zod';

export const servicePort = 5819;
const logFile = z.object({
	volume: z.string(),
	name: z.string(),
	size: z.number(),
	modified: z.number(),
	recent: z.boolean(),
	revision: z.string(),
});
export type RobotFile = z.infer<typeof logFile>;
export const listing = z.object({
	paused: z.boolean(),
	volumes: z.array(z.object({ name: z.string(), free: z.number() })),
	files: z.array(logFile),
});

export const sharingVersion = 1;
export const hello = z.object({ version: z.number(), robot: z.uuid().nullable(), link: z.string().nullable() });
export const update = z.object({ name: z.string(), value: z.union([z.instanceof(Uint8Array), z.string(), z.null()]) });

const reference = logFile.pick({ volume: true, name: true, revision: true });
export const changes = z.union([
	z.object({ files: z.array(reference).min(1), next: z.null() }),
	z.object({ files: z.tuple([reference]), next: z.string() }),
]);
export const failedFiles = z.array(z.string());

export const cloudStatus = z.object({
	state: z.enum(['waiting', 'unlinked', 'setup', 'offline', 'connected', 'error']),
	team: z.string().optional(),
	relay: z.enum(['available', 'off', 'paused', 'connecting']).optional(),
	uploads: z.enum(['off', 'paused', 'checking', 'retry', 'current']).optional(),
	lastUpload: z.number().optional(),
});
export type CloudStatus = z.infer<typeof cloudStatus>;
