// Cloud's HTTP API for a team's own tools, see the cloud-api spec, and the hosted MCP server, see `mcp.ts`. Requests use the team's API key from
// `.doglog/api-key` in its storage, and change the team's runs like members' Studios do, see `runs.ts`.
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { HttpRouterWithHono } from 'convex-helpers/server/hono';
import { ConvexError } from 'convex/values';
import { cors } from 'hono/cors';
import { etag, RETAINED_304_HEADERS } from 'hono/etag';
import { createMiddleware } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { httpAction, type ActionCtx } from './_generated/server';
import { ssoCallback } from './sso';
import { mcp, serverCard } from './mcp';
import { type Change, maxListed } from './runs';

type AppEnv = { Bindings: { [K in keyof ActionCtx]: ActionCtx[K] }; Variables: Record<never, never> };

// Objects are strict, so fields the API doesn't know are refused instead of ignored
const detailFields = {
	start: z.string().optional().openapi({
		description: 'When the run started, with its UTC offset',
		example: '2027-03-13T16:12:04-07:00',
	}),
	duration: z.number().optional().openapi({ description: 'Seconds' }),
	event: z.string().optional().openapi({ example: 'CAPH' }),
	match: z.string().optional().openapi({ example: 'Q18' }),
	team: z.number().int().optional(),
	auto: z.boolean().optional(),
	teleop: z.boolean().optional(),
};
const details = z.strictObject(detailFields).openapi('RunDetails');
const runRef = z
	.strictObject({ id: z.string().optional(), key: z.string().optional() })
	.refine((ref) => (ref.id === undefined) !== (ref.key === undefined), 'Pass a run `id` or `key`')
	.openapi('RunRef', {
		description: "A run by its ID, or by a key of the tool's choosing, which makes it when there's none",
	});
const fileRef = z
	.strictObject({ id: z.string().optional(), path: z.string().optional() })
	.refine((ref) => (ref.id === undefined) !== (ref.path === undefined), 'Pass a file `id` or `path`')
	.openapi('FileRef', { description: 'A file by its ID, or by its path in storage' });
const kind = z.enum(['log', 'video']);
const videoFields = {
	camera: z.string().optional().openapi({ example: 'Stands' }),
	offset: z.number().optional().openapi({
		description: "Seconds, a moment in the video is the moment in the run's log plus the offset",
		example: -3.42,
	}),
	youtube: z.string().optional(),
};
const change = z
	.discriminatedUnion('type', [
		z
			.strictObject({
				type: z.literal('add'),
				kind,
				path: z.string().optional(),
				size: z.number().int().optional(),
				run: runRef.optional(),
				details: details.optional(),
				...videoFields,
			})
			.openapi({
				description: 'Add a file, or update the size of one already at the path. A YouTube video has a link instead.',
			}),
		z.strictObject({ type: z.literal('update'), file: fileRef, ...videoFields }),
		z.strictObject({ type: z.literal('details'), run: runRef, details }),
		z
			.strictObject({ type: z.literal('move'), from: z.string(), to: z.string(), run: runRef.optional() })
			.openapi({ description: 'A file moved in storage, optionally to another run' }),
		z.strictObject({ type: z.literal('assign'), file: fileRef, run: runRef }),
		z
			.strictObject({ type: z.literal('remove'), file: fileRef })
			.openapi({ description: 'Remove a file from Cloud, not from storage' }),
		z.strictObject({ type: z.literal('removeRun'), run: z.string() }),
	])
	.openapi('Change');

const run = z.object({ id: z.string(), key: z.string().optional(), ...detailFields }).openapi('Run');
const file = z
	.object({
		id: z.string(),
		runId: z.string().optional(),
		kind,
		path: z.string().optional(),
		size: z.number().optional(),
		...videoFields,
		missing: z
			.literal(true)
			.optional()
			.openapi({ description: "Storage didn't have the file when Studio last listed it" }),
	})
	.openapi('File');
const errorResponse = z
	.object({ statusCode: z.number(), error: z.string(), code: z.string(), message: z.string() })
	.openapi('Error');

const jsonResponse = (schema: z.ZodType, description: string) => ({
	content: { 'application/json': { schema } },
	description,
});

const validationError = (message: string) => ({
	statusCode: 400,
	error: 'Bad Request',
	code: 'E_VALIDATION',
	message,
});

const app = new OpenAPIHono<AppEnv>({
	defaultHook: (result, c) => {
		if (!result.success) {
			const unknown = result.error.issues.flatMap((issue) =>
				issue.code === 'unrecognized_keys' ? issue.keys.map((key) => [...issue.path, key].join('.')) : [],
			);
			const [issue] = result.error.issues;
			return c.json(
				validationError(
					unknown.length > 0
						? `Fields the API doesn't know: ${unknown.join(', ')}. Keep your own data in your team's storage.`
						: issue
							? `${issue.path.join('.') || 'Request'}: ${issue.message}`
							: 'Invalid request',
				),
				400,
			);
		}
		return undefined;
	},
}).onError((error, c) => {
	// A body that isn't JSON
	if (error instanceof HTTPException && (error.status === 400 || error.status === 415)) {
		return c.json(
			validationError(error.status === 415 ? 'Send JSON, with `Content-Type: application/json`.' : error.message),
			400,
		);
	}
	console.error(error);
	return c.json(
		{
			statusCode: 500,
			error: 'Internal Server Error',
			code: 'E_INTERNAL_ERROR',
			message: 'An internal error occurred',
		},
		500,
	);
});

async function sha256(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const authenticate = createMiddleware<{ Bindings: AppEnv['Bindings']; Variables: { teamId: Id<'teams'> } }>(
	async (c, next) => {
		const key = /^Bearer (\S+)$/u.exec(c.req.header('Authorization') ?? '')?.[1];
		const teamId =
			key === undefined ? null : await c.env.runQuery(internal.apiKeys.teamForHash, { hash: await sha256(key) });
		if (!teamId) {
			return c.json(
				{
					statusCode: 401,
					error: 'Unauthorized',
					code: 'E_UNAUTHORIZED',
					message: "Use your team's API key from `.doglog/api-key` in its storage.",
				},
				401,
			);
		}
		c.set('teamId', teamId);
		return next();
	},
);

app.openAPIRegistry.registerComponent('securitySchemes', 'apiKey', {
	type: 'http',
	scheme: 'bearer',
	description: "The team's API key, from `.doglog/api-key` in its storage",
});

const listRuns = createRoute({
	method: 'get',
	path: '/v1/runs',
	operationId: 'listRuns',
	tags: ['Runs'],
	summary: "List the team's files and the runs they're in, a page at a time",
	description:
		"Files come in path order, with the runs they're in. A run whose files span pages is in each of them. Pass `nextCursor` as `cursor` to get the next page, until it's `null`.",
	middleware: [authenticate] as const,
	request: {
		query: z.object({
			cursor: z.string().optional().openapi({ description: "The previous page's `nextCursor`" }),
			limit: z.coerce
				.number()
				.int()
				.min(1)
				.max(maxListed)
				.default(100)
				.openapi({ description: `Most files in the page, up to ${maxListed}` }),
		}),
	},
	responses: {
		200: jsonResponse(
			z.object({
				runs: z.array(run),
				files: z.array(file),
				nextCursor: z.string().nullable().openapi({ description: 'Gets the next page, `null` on the last' }),
			}),
			"A page of the team's files and their runs",
		),
		400: jsonResponse(errorResponse, 'The limit or cursor is invalid'),
		401: jsonResponse(errorResponse, 'Missing or wrong API key'),
	},
});

app.openapi(listRuns, async (c) => {
	const { cursor, limit } = c.req.valid('query');
	try {
		return c.json(
			await c.env.runQuery(internal.runs.listForTeam, { teamId: c.var.teamId, cursor: cursor ?? null, limit }),
			200,
		);
	} catch (error) {
		if (error instanceof ConvexError) {
			return c.json(validationError(String(error.data)), 400);
		}
		throw error;
	}
});

const applyChanges = createRoute({
	method: 'post',
	path: '/v1/changes',
	operationId: 'applyChanges',
	tags: ['Runs'],
	summary: "Change the team's runs and files, in order",
	middleware: [authenticate] as const,
	request: {
		body: {
			content: { 'application/json': { schema: z.strictObject({ changes: z.array(change).max(500) }) } },
			required: true,
		},
	},
	responses: {
		200: jsonResponse(z.object({ ok: z.literal(true) }), 'The changes were applied'),
		400: jsonResponse(errorResponse, 'A change is invalid, or has fields the API does not know'),
		401: jsonResponse(errorResponse, 'Missing or wrong API key'),
	},
});

app.openapi(applyChanges, async (c) => {
	const { changes } = c.req.valid('json');
	try {
		await c.env.runMutation(internal.runs.applyForTeam, {
			teamId: c.var.teamId,
			changes: changes as Change[],
			source: 'api',
		});
	} catch (error) {
		if (error instanceof ConvexError) {
			return c.json(validationError(String(error.data)), 400);
		}
		// The schema above checks everything else Convex's arguments do
		if (error instanceof Error && error.message.includes('ArgumentValidationError')) {
			return c.json(validationError("An `id` or `removeRun` change's `run` isn't a run or file ID."), 400);
		}
		throw error;
	}
	return c.json({ ok: true as const }, 200);
});

app.doc31('/v1/openapi.json', {
	openapi: '3.1.0',
	info: {
		title: 'DogLog Cloud API',
		version: '1.0.0',
		description: "Add and change a team's runs and files in Cloud, for the team's own tools.",
	},
	servers: [{ url: 'https://api.doglog.studio' }],
	security: [{ apiKey: [] }],
});

const cardType = 'application/mcp-server-card+json';
const discovery = cors({
	allowMethods: ['GET'],
	allowHeaders: ['Content-Type', 'If-None-Match'],
	exposeHeaders: ['ETag'],
});
function discoveryDocument(path: string, type: string, document: () => object) {
	app.options(path, discovery);
	const validate = etag({
		retainedHeaders: [...RETAINED_304_HEADERS, 'Access-Control-Allow-Origin', 'Access-Control-Expose-Headers'],
	});
	app.get(path, discovery, validate, (c) =>
		c.body(JSON.stringify(document()), 200, {
			'Content-Type': type,
			'Cache-Control': 'public, max-age=3600',
		}),
	);
}

discoveryDocument(`${mcp.path}/server-card`, cardType, serverCard);
discoveryDocument('/.well-known/ai-catalog.json', 'application/ai-catalog+json', () => ({
	specVersion: '0.9',
	entries: [{ identifier: 'urn:air:doglog.studio:doglog:mcp', type: cardType, url: `${mcp.resource}/server-card` }],
}));

const router = new HttpRouterWithHono<ActionCtx>(app);
// The hosted MCP server and its OAuth endpoints, see `mcp.ts`. Convex routes take precedence over the API's.
mcp.registerRoutes(router);
router.route({
	path: '/relay/redeem',
	method: 'POST',
	handler: httpAction(async (ctx, request) => {
		const ticket = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
		const ok = ticket && (await ctx.runMutation(internal.relay.redeem, { ticket }));
		return new Response(null, { status: ok ? 204 : 401 });
	}),
});

const downloadHeaders = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Headers': 'Authorization',
	'Access-Control-Allow-Methods': 'GET',
	'Cache-Control': 'private, no-store',
};
router.route({
	path: '/registry/download',
	method: 'OPTIONS',
	handler: httpAction(async () => new Response(null, { status: 204, headers: downloadHeaders })),
});
router.route({
	path: '/registry/download',
	method: 'GET',
	handler: httpAction(async (ctx, request) => {
		const params = new URL(request.url).searchParams;
		const storageId = await ctx.runQuery(internal.registry.authorize, {
			id: params.get('id') ?? '',
			hash: params.get('hash') ?? '',
		});
		const file = storageId && (await ctx.storage.get(storageId));
		return new Response(file, { status: file ? 200 : 404, headers: downloadHeaders });
	}),
});

router.route({ pathPrefix: '/oauth/sso/', method: 'GET', handler: ssoCallback });

export default router;
