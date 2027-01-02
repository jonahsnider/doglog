import { dispatchCommand } from '@/commands/dispatch-command';
import { replyStorage } from './storage';
import type { HotkeyChord } from '@tanstack/react-hotkeys';
import * as z from 'zod';
import type { CommandTrigger, Json, CommandVariation } from '../../../packages/extension-sdk/src/command';
import PuzzleIcon from 'lucide-react/icons/puzzle';
import {
	type CommandCaller,
	matchesIntent,
	type RegisteredCommand,
	type RegisteredTrigger,
	runInteractive,
} from '@/commands/registry';
import { createElement } from 'react';
import { DynamicVariations } from './dynamic-variations';
import type { MenuEntry } from '@/components/app-context-menu';
import { commandVariations } from './manifest';
import { originalEntry } from '@/data/alias-entry';
import { ProcessorEntry } from '@/data/processor-entry';
import { type Entry, getTimeRange, getVisibleEntries } from '@/data/data-store';
import { supportsExtensions } from '@/embed/mode';
import { seek } from '@/timeline/timeline';
import { historyDelta, micros, timeline } from './bridge-data';
import { reportDiagnostic } from './diagnostics';
import { bundle } from './log-parsers';
import { getExtensions, watchExtensions, type Extension } from './manager';
import type { ExtensionCommand } from './manifest';

export type CommandItem = Omit<RegisteredCommand, 'handles' | 'shortcut'> &
	Required<Pick<RegisteredCommand, 'handles'>> & {
		shortcut?: HotkeyChord | undefined;
		extension: Extension;
		command: ExtensionCommand;
	};
type Surface = 'palette' | 'widget' | 'timeline' | 'entry' | 'mcp';

function onSurface(command: ExtensionCommand, surface: Surface) {
	return surface === 'mcp' ? command.mcp === true : (command.contexts ?? ['palette']).includes(surface);
}

function register(extension: Extension, command: ExtensionCommand): CommandItem {
	const { manifest } = extension;
	const choices = command.variations;
	return {
		extension,
		command,
		id: `${manifest.id}/${command.id}`,
		name: command.name,
		description: command.description,
		icon: PuzzleIcon,
		manifest,
		public: command.public === true,
		handles: (intent, target, widget) =>
			widget === undefined && (command.intents?.some((declared) => matchesIntent(declared, intent, target)) ?? false),
		variations:
			typeof choices === 'string'
				? async (trigger, caller, signal) =>
						commandVariations.parse(await invoke({ extension, command }, trigger, caller, undefined, choices, signal))
				: choices,
		run: (trigger, caller, variationId) => invoke({ extension, command }, trigger, caller, variationId),
	};
}

/** The commands of active extensions, only those on `surface` if it's set */
export function extensionCommands(extensions: readonly Extension[], surface?: Surface) {
	return extensions.flatMap((extension) =>
		extension.active
			? (extension.manifest.commands ?? [])
					.filter((command) => surface === undefined || onSurface(command, surface))
					.map((command) => register(extension, command))
			: [],
	);
}

export function availableCommands(surface?: Surface) {
	return supportsExtensions ? extensionCommands(getExtensions(), surface) : [];
}

export function listExtensionCommands() {
	return availableCommands('mcp').map(({ id, command }) => ({
		id,
		name: command.name,
		description: command.description,
		hasVariations: command.variations !== undefined,
	}));
}

function agentCommand(id: string) {
	const item = availableCommands('mcp').find((entry) => entry.id === id);
	if (!item) {
		throw new Error('This extension command is unavailable to agents.');
	}
	return item;
}

export function listCommandVariations(id: string, args?: unknown) {
	const { variations } = agentCommand(id);
	return typeof variations === 'function'
		? variations({ type: 'mcp', args: z.json().parse(args ?? null) })
		: (variations ?? []);
}

export async function runExtensionCommand(id: string, args?: unknown, variationId?: string) {
	return z
		.json()
		.parse(
			await dispatchCommand(
				agentCommand(id),
				{ type: 'mcp', args: z.json().parse(args ?? null) },
				undefined,
				false,
				variationId,
			),
		);
}

export async function commandSamples(entry: Entry, start: number, signal: AbortSignal) {
	const source = originalEntry(entry);
	if (source instanceof ProcessorEntry) {
		await source.ready(signal);
	}
	signal.throwIfAborted();
	const delta = historyDelta(entry, start)?.delta;
	return { timestamps: delta?.timestamps ?? [], values: delta?.values ?? [] };
}

/** What the command gets, which has a reference in place of the resource */
async function commandTrigger(trigger: RegisteredTrigger): Promise<CommandTrigger> {
	if (trigger.type !== 'intent') {
		return trigger;
	}
	const { type, intent, getRef, args } = trigger;
	return { type, intent, resource: await getRef(), args: args ?? null };
}

async function invoke(
	{ extension, command }: Pick<CommandItem, 'extension' | 'command'>,
	request: RegisteredTrigger,
	caller?: CommandCaller,
	variationId?: string,
	provider?: string,
	externalSignal?: AbortSignal,
) {
	const id = `${extension.manifest.id}/${command.id}`;
	const ancestors = [...(caller?.ancestors ?? []), id];
	if (caller?.ancestors?.includes(id) === true) {
		throw new Error(`Commands can't run each other in a loop: ${ancestors.join(' > ')}.`);
	}
	const controller = new AbortController();
	const signal = AbortSignal.any([
		controller.signal,
		...(externalSignal ? [externalSignal] : []),
		AbortSignal.timeout(30000),
		...(caller?.signal ? [caller.signal] : []),
	]);
	const check = () => {
		if (!getExtensions().includes(extension) || !extension.active) {
			controller.abort(new Error('The extension is no longer active.'));
		}
	};
	const stop = watchExtensions(check);
	try {
		check();
		signal.throwIfAborted();
		const [{ startCommandSandbox }, { buildCatalog }, { replyDashboard }, { replyCommands }, pages, bytes, trigger] =
			await Promise.all([
				import('./parser-sandbox'),
				import('./bridge'),
				import('./dashboard'),
				import('./command-requests'),
				import('./open-page'),
				bundle({ extension, parser: { name: command.name, entrypoint: provider ?? command.entrypoint } }, signal),
				commandTrigger(request),
			]);
		// A command run by another one stays with the dashboard the chain started from
		const dashboardId = caller ? caller.dashboardId : 'dashboardId' in request ? request.dashboardId : undefined;
		const port = await startCommandSandbox(bytes, signal);
		signal.throwIfAborted();
		const start = getTimeRange()?.start ?? 0;
		const visible = getVisibleEntries();
		const { catalog, entries } = buildCatalog(visible);
		return await new Promise<Json>((resolve, reject) => {
			signal.addEventListener(
				'abort',
				() => reject(signal.reason instanceof Error ? signal.reason : new Error('Command canceled.')),
				{ once: true },
			);
			port.addEventListener('message', ({ data }: MessageEvent<Record<string, unknown>>) => {
				try {
					if (
						provider !== undefined &&
						!['samples', 'error', 'result'].includes(String(data['kind'])) &&
						!z
							.object({ kind: z.enum(['dashboard', 'storage']), request: z.object({ action: z.literal('get') }) })
							.safeParse(data).success
					) {
						throw new Error('Variation providers can only read Studio data.');
					}
					switch (data['kind']) {
						case 'storage':
							void replyStorage(extension.manifest.id, data['request'], data['reply']);
							break;
						case 'resource':
							void import('./resource-links').then(({ replyResource }) =>
								replyResource(data['request'], data['reply']),
							);
							break;
						case 'dashboard':
							void replyDashboard(data['request'], data['reply'], dashboardId);
							break;
						case 'commands':
							void replyCommands(data['request'], data['reply'], {
								extensionId: extension.manifest.id,
								dashboardId,
								ancestors,
								signal,
							});
							break;
						case 'samples': {
							const entry = entries.get(z.string().parse(data['id']));
							const reply = data['reply'];
							if (!entry || !(reply instanceof MessagePort)) {
								throw new Error('Invalid sample request.');
							}
							void commandSamples(entry, start, signal)
								// oxlint-disable-next-line unicorn/require-post-message-target-origin -- MessagePort has no origin argument.
								.then((samples) => reply.postMessage(samples))
								.catch(reject)
								.finally(() => reply.close());
							break;
						}
						case 'seek':
							seek(start + Math.round(z.number().parse(data['time']) * micros));
							break;
						case 'notify':
							pages.notify(extension.manifest, data['message'], data['action']);
							break;
						case 'openPage':
							pages.openPage(extension.manifest, data['target']);
							break;
						case 'result':
							resolve(z.json().parse(data['value']));
							break;
						case 'error':
							reject(new Error(z.string().parse(data['message'])));
							break;
						default:
							throw new Error('Invalid command response.');
					}
				} catch (error) {
					reject(error instanceof Error ? error : new Error(String(error)));
				}
			});
			port.start();
			port.postMessage({ ...catalog, timeline: timeline(start, visible, catalog), trigger, variationId });
		});
	} catch (error) {
		if (externalSignal?.aborted !== true) {
			reportDiagnostic(extension.key, command.id, 'error', String(error));
		}
		throw error;
	} finally {
		stop();
		// Also stops commands it ran and didn't wait for
		controller.abort(new Error('The command that ran this one has stopped.'));
	}
}

export function commandMenuItem(item: RegisteredCommand, trigger: RegisteredTrigger, label = item.name): MenuEntry {
	const parent = { id: item.id, label };
	const choices = item.variations;
	if (!choices) {
		return { ...parent, description: item.manifest?.name, onSelect: () => runInteractive(item, trigger) };
	}
	const actions = (options: readonly CommandVariation[]) =>
		options.map((choice) => ({
			id: choice.id,
			label: choice.name,
			description: choice.description,
			onSelect: () => runInteractive(item, trigger, undefined, choice.id),
		}));
	if (typeof choices !== 'function') {
		return { ...parent, items: actions(choices) };
	}
	return {
		...parent,
		lazy: true,
		content: createElement(DynamicVariations, {
			load: async (signal: AbortSignal) => actions(await choices(trigger, undefined, signal)),
		}),
	};
}

export function commandMenu(trigger: Extract<CommandTrigger, { type: 'entry' | 'widget' | 'timeline' }>): MenuEntry[] {
	return availableCommands(trigger.type).map((item) => commandMenuItem(item, trigger));
}
