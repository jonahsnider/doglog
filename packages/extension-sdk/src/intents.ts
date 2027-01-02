import type { ResourceRef } from './resources.ts';
import type { Json } from './storage.ts';

/** An intent another extension can also use, ex. `example.scouting/compare`. */
export type CustomIntent = `${string}/${string}`;
export type Intent = 'open' | 'visualize' | 'export' | CustomIntent;

export type CommandVariation = {
	readonly id: string;
	readonly name: string;
	readonly description?: string | undefined;
};
export type CommandInfo = {
	readonly hasVariations?: boolean;

	/** `extensionId/commandId`, or an ID such as `studio.open` for Studio's own commands. */
	readonly id: string;
	readonly name: string;
	readonly description?: string | undefined;
};

export type IntentOptions = {
	readonly variationId?: string | undefined;
	/** ID of the command to run, from `studio.intents.commands`. */
	readonly command?: string | undefined;
};
export type VisualizeOptions = IntentOptions & {
	/** Widget type to show the entry in, such as `graph` or `extensionId/widgetId`. Studio picks one by default. */
	readonly widget?: string | undefined;
};
export type RunIntentOptions = VisualizeOptions & {
	/** Passed to extension commands. Studio's own commands ignore it. */
	readonly args?: Json | undefined;
};

export type SimulatorTarget = { host?: string | undefined; port?: number | undefined };

export type CommandsRequest =
	| { action: 'startSimulator' }
	| { action: 'watchSimulator'; target: SimulatorTarget }
	| { action: 'list' }
	| { action: 'variations'; id: string; args?: Json | undefined }
	| { action: 'run'; id: string; variationId?: string | undefined; args?: Json | undefined }
	| { action: 'match'; intent: string; resource: ResourceRef; widget?: string | undefined }
	| ({ action: 'intent' | 'intentVariations'; intent: string; resource: ResourceRef } & RunIntentOptions);
export type CommandsReply = { value: unknown } | { error: string; commands?: readonly CommandInfo[] | undefined };

/** Runs a command directly, by its ID. */
export interface StudioCommands {
	/** This extension's commands, the ones other extensions made public and Studio's intent commands. */
	list(): Promise<readonly CommandInfo[]>;
	variations(id: string, args?: Json): Promise<readonly CommandVariation[]>;
	run(id: string, args?: Json, options?: { variationId: string }): Promise<Json>;
}

/** Asks for something to happen to a resource, and lets Studio find the command that does it. */
export interface StudioIntents {
	open(resource: ResourceRef, options?: IntentOptions): Promise<Json>;
	canOpen(resource: ResourceRef): Promise<boolean>;
	/** Adds an entry to the dashboard in view, or runs an extension's command for it. */
	visualize(resource: ResourceRef, options?: VisualizeOptions): Promise<Json>;
	canVisualize(resource: ResourceRef, options?: Pick<VisualizeOptions, 'widget'>): Promise<boolean>;
	export(resource: ResourceRef, options?: IntentOptions): Promise<Json>;
	canExport(resource: ResourceRef): Promise<boolean>;
	variations(
		intent: Intent,
		resource: ResourceRef,
		options?: Omit<RunIntentOptions, 'variationId'>,
	): Promise<readonly CommandVariation[]>;
	run(intent: Intent, resource: ResourceRef, options?: RunIntentOptions): Promise<Json>;
	canRun(intent: Intent, resource: ResourceRef): Promise<boolean>;
	/** Commands that match, Studio's own first. Matching doesn't run any extension code. */
	commands(intent: Intent, resource: ResourceRef): Promise<readonly CommandInfo[]>;
}

/** Why an intent failed when several extension commands match it. Pass the ID of one of `commands` as the `command` option. */
export type AmbiguousIntentError = Error & {
	readonly name: 'AmbiguousIntentError';
	readonly commands: readonly CommandInfo[];
};

type Send = (request: CommandsRequest) => Promise<unknown>;

export function createCommands(send: Send): StudioCommands {
	return {
		list: async () => (await send({ action: 'list' })) as readonly CommandInfo[],
		variations: async (id, args) => (await send({ action: 'variations', id, args })) as readonly CommandVariation[],
		run: async (id, args, options) =>
			(await send({ action: 'run', id, args, variationId: options?.variationId })) as Json,
	};
}

export function createIntents(send: Send): StudioIntents {
	const run = async (intent: string, resource: ResourceRef, options?: RunIntentOptions) =>
		(await send({ action: 'intent', intent, resource, ...options })) as Json;
	const match = async (intent: string, resource: ResourceRef, widget?: string) =>
		(await send({ action: 'match', intent, resource, widget })) as readonly CommandInfo[];
	const matches = async (...request: Parameters<typeof match>) => (await match(...request)).length > 0;
	return {
		open: (resource, options) => run('open', resource, options),
		canOpen: (resource) => matches('open', resource),
		visualize: (resource, options) => run('visualize', resource, options),
		canVisualize: (resource, options) => matches('visualize', resource, options?.widget),
		export: (resource, options) => run('export', resource, options),
		canExport: (resource) => matches('export', resource),
		run,
		variations: async (intent, resource, options) =>
			(await send({ action: 'intentVariations', intent, resource, ...options })) as readonly CommandVariation[],
		canRun: (intent, resource) => matches(intent, resource),
		commands: (intent, resource) => match(intent, resource),
	};
}
