// Answers extensions that look for commands or run them, directly or by intent
import { canStartOrRestartSimulator, runStartSimulator } from '@/simulator/start-simulator';
import { watchSimulatorTarget } from '@/simulator/watch-session';
import { dispatchCommand } from '@/commands/dispatch-command';
import * as z from 'zod';
import { currentDashboard } from '@/commands/dashboard-commands';
import { intentCommands } from '@/commands/intent-commands';
import { type CommandCaller, type IntentTarget, preferredCommand, type RegisteredCommand } from '@/commands/registry';
import { flushData } from '@/data/data-store';
import { getRouter } from '@/lib/app-router';
import type { CommandInfo, CommandsReply, CommandsRequest } from '../../../packages/extension-sdk/src/intents';
import type { ResourceRef } from '../../../packages/extension-sdk/src/resources';
import { availableCommands } from './commands';
import { resolveResource, resourceRefSchema } from './resources';
import { findSource } from './source-refs';

const args = z.json().optional();
const intentFields = z.object({ intent: z.string(), resource: resourceRefSchema, widget: z.string().optional() });
const requestSchema = z.discriminatedUnion('action', [
	z.strictObject({ action: z.literal('startSimulator') }),
	z.strictObject({
		action: z.literal('watchSimulator'),
		target: z.strictObject({ host: z.string().optional(), port: z.number().optional() }),
	}),
	z.object({ action: z.literal('list') }),
	z.object({ action: z.enum(['run', 'variations']), id: z.string(), args, variationId: z.string().optional() }),
	intentFields.extend({ action: z.literal('match') }),
	intentFields.extend({
		action: z.enum(['intent', 'intentVariations']),
		variationId: z.string().optional(),
		command: z.string().optional(),
		args,
	}),
]) satisfies z.ZodType<CommandsRequest>;
type IntentInput = Pick<z.infer<typeof intentFields>, 'intent' | 'resource' | 'widget'>;

const studioCommands: readonly RegisteredCommand[] = Object.values(intentCommands);

/** Studio's intent commands, the extension's own and those other extensions made public */
function commandsFor(extensionId: string): RegisteredCommand[] {
	return [...studioCommands, ...availableCommands()].filter(
		(command) => command.public || command.manifest?.id === extensionId,
	);
}

/** What a reference is to, `undefined` when it isn't open */
function findTarget(ref: ResourceRef): IntentTarget | undefined {
	const resolved = resolveResource(ref);
	if (resolved?.type === 'entry') {
		return { type: 'entry', entry: resolved.entry };
	}
	return resolved && { type: resolved.type, source: resolved.type === 'source' ? resolved.source : undefined };
}

/** Whether Studio could open what a reference to something that isn't open is to, ex. a recording or a team's dashboard */
function canLoad(ref: ResourceRef): boolean {
	const source = ref.type === 'entry' ? ref.source : ref;
	if (source.type === 'source') {
		return source.kind === 'recording' && !findSource(source);
	}
	return (
		ref.type === 'dashboard' || (ref.type === 'pane' && !resolveResource({ type: 'dashboard', id: ref.dashboardId }))
	);
}

/** The commands an extension can use for an intent, Studio's own first. Doesn't run any extension code. */
function matchCommands(extensionId: string, { intent, resource, widget }: IntentInput) {
	flushData();
	const target = findTarget(resource);
	// Only Studio can open what isn't open yet, everything else needs the resource
	const commands = target ? commandsFor(extensionId) : canLoad(resource) ? [intentCommands.open] : [];
	return {
		target: target ?? { type: resource.type },
		matches: commands.filter(
			(command: RegisteredCommand) => command.handles?.(intent, target ?? { type: resource.type }, widget) === true,
		),
	};
}

class AmbiguousIntent extends Error {
	readonly matches: readonly RegisteredCommand[];
	constructor(intent: string, matches: readonly RegisteredCommand[]) {
		super(
			`Several commands can handle "${intent}": ${matches.map(({ id }) => id).join(', ')}. Pass one as the command option.`,
		);
		this.matches = matches;
	}
}

function chooseCommand(
	matches: readonly RegisteredCommand[],
	{ intent, command, widget }: IntentInput & { command?: string | undefined },
) {
	if (command !== undefined) {
		const chosen = matches.find(({ id }) => id === command);
		if (!chosen) {
			throw new Error(`The command "${command}" is unavailable or can't handle "${intent}" for this resource.`);
		}
		return chosen;
	}
	if (matches.length === 0) {
		throw new Error(
			widget === undefined
				? `No command can handle "${intent}" for this resource.`
				: `The widget type "${widget}" can't show this resource.`,
		);
	}
	const preferred = preferredCommand(matches);
	if (!preferred) {
		throw new AmbiguousIntent(intent, matches);
	}
	return preferred;
}

function runIntent(
	input: IntentInput & {
		command?: string | undefined;
		args?: z.infer<typeof args>;
		variationId?: string | undefined;
		action?: string;
	},
	caller: CommandCaller,
) {
	const { matches, target } = matchCommands(caller.extensionId, input);
	const command = chooseCommand(matches, input);
	const dashboardId = currentDashboard(getRouter())?.id;
	// A prerendered widget can't act on the visible dashboard
	if (command === intentCommands.visualize && caller.dashboardId !== undefined && caller.dashboardId !== dashboardId) {
		throw new Error('This dashboard is no longer visible.');
	}
	return dispatchCommand(
		command,
		{
			type: 'intent',
			intent: input.intent,
			target,
			getRef: () => input.resource,
			widget: input.widget,
			args: input.args,
			dashboardId,
			interactive: false,
		},
		caller,
		input.action === 'intentVariations',
		input.variationId,
	);
}

const describe = ({ id, name, description, variations }: RegisteredCommand): CommandInfo => ({
	id,
	name,
	description,
	...(variations && { hasVariations: true }),
});

/** Run a command by its ID. Studio's own take what their intent needs as their arguments. */
function runCommand(
	id: string,
	input: z.infer<typeof args>,
	caller: CommandCaller,
	discover: boolean,
	variationId?: string,
) {
	const command = commandsFor(caller.extensionId).find((item) => item.id === id);
	if (!command) {
		throw new Error(`The command "${id}" is unavailable.`);
	}
	const studio = Object.entries(intentCommands).find(([, item]) => item === command);
	if (!studio || discover || variationId !== undefined) {
		return dispatchCommand(command, { type: 'command', args: input ?? null }, caller, discover, variationId);
	}
	const { resource, widget } = intentFields.omit({ intent: true }).parse(input);
	return runIntent({ intent: studio[0], resource, widget, command: id }, caller);
}

/** Answer a request from an extension */
export function requestCommands(request: unknown, caller: CommandCaller): unknown {
	caller.signal?.throwIfAborted();
	const { extensionId } = caller;
	const input = requestSchema.parse(request);
	switch (input.action) {
		case 'startSimulator':
			if (!STUDIO_DESKTOP) {
				throw new Error('Start a simulator in the desktop app.');
			}
			if (!canStartOrRestartSimulator()) {
				throw new Error('Disconnect from the current simulator before restarting.');
			}
			runStartSimulator();
			return null;
		case 'watchSimulator':
			return watchSimulatorTarget(input.target, 'extension');
		case 'list':
			return commandsFor(extensionId).map((command) => describe(command));
		case 'match':
			return matchCommands(extensionId, input).matches.map((command) => describe(command));
		case 'intentVariations':
		case 'intent':
			return runIntent(input, caller);
		case 'variations':
		case 'run':
			return runCommand(input.id, input.args, caller, input.action === 'variations', input.variationId);
		default:
			throw new Error('Unknown command request.');
	}
}

export async function replyCommands(request: unknown, reply: unknown, caller: CommandCaller) {
	if (!(reply instanceof MessagePort)) {
		return;
	}
	let result: CommandsReply;
	try {
		result = { value: await requestCommands(request, caller) };
	} catch (error) {
		result = {
			error: error instanceof Error ? error.message : String(error),
			...(error instanceof AmbiguousIntent && { commands: error.matches.map((command) => describe(command)) }),
		};
	}
	reply.postMessage(result, []);
	reply.close();
}
