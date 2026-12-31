import { replyStorage } from './storage';
import * as z from 'zod';
import type { CommandTrigger, Json } from '../../../packages/extension-sdk/src/command';
import type { MenuAction } from '@/components/app-context-menu';
import { toastManager } from '@/components/toast';
import { originalEntry } from '@/data/alias-entry';
import { ProcessorEntry } from '@/data/processor-entry';
import { type Entry, getTimeRange, getVisibleEntries } from '@/data/data-store';
import { supportsExtensions } from '@/embed/mode';
import { seek } from '@/timeline/timeline';
import { historyDelta, micros } from './bridge-data';
import { reportDiagnostic } from './diagnostics';
import { bundle } from './log-parsers';
import { getExtensions, watchExtensions, type Extension } from './manager';
import type { ExtensionCommand } from './manifest';

export type CommandItem = { extension: Extension; command: ExtensionCommand; id: string };
type Surface = 'palette' | 'widget' | 'timeline' | 'entry' | 'mcp';

function onSurface(command: ExtensionCommand, surface: Surface) {
	return surface === 'mcp' ? command.mcp === true : (command.contexts ?? ['palette']).includes(surface);
}

export function extensionCommands(extensions: readonly Extension[], surface: Surface) {
	return extensions.flatMap((extension) =>
		extension.active
			? (extension.manifest.commands ?? [])
					.filter((command) => onSurface(command, surface))
					.map((command) => ({ extension, command, id: `${extension.manifest.id}/${command.id}` }))
			: [],
	);
}

function available(surface: Surface) {
	return supportsExtensions ? extensionCommands(getExtensions(), surface) : [];
}

export function listExtensionCommands() {
	return available('mcp').map(({ id, command }) => ({ id, name: command.name, description: command.description }));
}

export function runExtensionCommand(id: string, args?: unknown) {
	const item = available('mcp').find((entry) => entry.id === id);
	if (!item) {
		return Promise.reject(new Error('This extension command is unavailable to agents.'));
	}
	return invoke(item, { type: 'mcp', args: z.json().parse(args ?? null) });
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

async function invoke({ extension, command }: CommandItem, trigger: CommandTrigger) {
	const controller = new AbortController();
	const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]);
	const check = () => {
		if (!getExtensions().includes(extension) || !extension.active) {
			controller.abort(new Error('The extension is no longer active.'));
		}
	};
	const stop = watchExtensions(check);
	try {
		check();
		signal.throwIfAborted();
		const [{ startCommandSandbox }, { buildCatalog, timeline }, { replyDashboard }, pages, bytes] = await Promise.all([
			import('./parser-sandbox'),
			import('./bridge'),
			import('./dashboard'),
			import('./open-page'),
			bundle({ extension, parser: command }, signal),
		]);
		const port = await startCommandSandbox(bytes, signal);
		signal.throwIfAborted();
		const start = getTimeRange()?.start ?? 0;
		const { catalog, entries } = buildCatalog(getVisibleEntries());
		return await new Promise<Json>((resolve, reject) => {
			signal.addEventListener(
				'abort',
				() => reject(signal.reason instanceof Error ? signal.reason : new Error('Command canceled.')),
				{ once: true },
			);
			port.addEventListener('message', ({ data }: MessageEvent<Record<string, unknown>>) => {
				try {
					switch (data['kind']) {
						case 'storage':
							void replyStorage(extension.manifest.id, data['request'], data['reply']);
							break;
						case 'dashboard':
							void replyDashboard(
								data['request'],
								data['reply'],
								'dashboardId' in trigger ? trigger.dashboardId : undefined,
							);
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
			port.postMessage({ ...catalog, timeline: timeline(start), trigger });
		});
	} catch (error) {
		reportDiagnostic(extension.key, command.id, 'error', String(error));
		throw error;
	} finally {
		stop();
		controller.abort();
	}
}

export function runInteractiveCommand(item: CommandItem, trigger: Exclude<CommandTrigger, { type: 'mcp' }>) {
	void invoke(item, trigger).catch((error: unknown) => {
		toastManager.add({ type: 'error', title: `Couldn’t run ${item.command.name}`, description: String(error) });
	});
}

export function commandMenu(trigger: Extract<CommandTrigger, { type: 'entry' | 'widget' | 'timeline' }>): MenuAction[] {
	return available(trigger.type).map((item) => ({
		id: item.id,
		label: item.command.name,
		description: item.extension.manifest.name,
		onSelect: () => runInteractiveCommand(item, trigger),
	}));
}
