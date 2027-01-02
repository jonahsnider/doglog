// What Studio's commands and extensions' commands have in common, so the palette, menus, shortcuts and extensions find
// and run both the same way. Each kind is listed where it's defined, see `appCommands()`, `intentCommands` and
// `extensionCommands()`.
import type { Hotkey } from '@tanstack/react-hotkeys';
import type { ComponentType, SVGProps } from 'react';
import { openCommandPaletteAt } from '@/commands/command-palette-handle';
import { toastManager } from '@/components/toast';
import type { Entry } from '@/data/data-store';
import type { Source } from '@/data/source-store';
import type { ExtensionIntent, ExtensionManifest } from '@/extensions/manifest';
import type { PaletteItem } from './palette-items';
import type { CommandVariation, CommandTrigger, Json } from '../../../packages/extension-sdk/src/command';
import type { ResourceRef } from '../../../packages/extension-sdk/src/resources';

/** The resource an intent is for */
export type IntentTarget = {
	readonly type: ResourceRef['type'];
	/** Set for an entry */
	readonly entry?: Entry | undefined;
	/** Set for a source that's open */
	readonly source?: Source | undefined;
};

export type IntentRequest = {
	readonly type: 'intent';
	readonly intent: string;
	readonly target: IntentTarget;
	/** The reference extension commands get, only made once one runs */
	readonly getRef: () => ResourceRef | Promise<ResourceRef>;
	/** The widget type to visualize it in, which only Studio's own command handles */
	readonly widget?: string | undefined;
	readonly args?: Json | undefined;
	/** The dashboard in view */
	readonly dashboardId: string | undefined;
	/** Whether the user asked for it in Studio, so problems with the dashboard show their usual toasts */
	readonly interactive: boolean;
};

export type RegisteredTrigger = Exclude<CommandTrigger, { type: 'intent' }> | IntentRequest;

/** Where an extension's request came from. Studio keeps it for the whole chain, extensions can't set any of it. */
export type CommandCaller = {
	readonly extensionId: string;
	/** The dashboard of the widget the chain started from, the only one the chain can act on */
	readonly dashboardId?: string | undefined;
	/** IDs of the commands that are waiting for this request, outermost first */
	readonly ancestors?: readonly string[] | undefined;
	/** Stops when the command that made the request stops */
	readonly signal?: AbortSignal | undefined;
};

export type RegisteredCommand = {
	/** Extension commands are `extensionId/commandId`. Studio's have no slash, so an extension can't take their IDs. */
	readonly id: string;
	readonly name: string;
	readonly description?: string | undefined;
	readonly icon: ComponentType<SVGProps<SVGSVGElement>>;
	readonly page?: boolean | undefined;
	readonly keywords?: readonly string[] | undefined;
	readonly shortcut?: Hotkey | undefined;
	/** The extension that adds it, unset for Studio's own */
	readonly manifest?: ExtensionManifest | undefined;
	/** Whether extensions other than the one that adds it can find and run it */
	readonly public: boolean;
	/** Whether it can do `intent` to the target. Matching must not run it. */
	readonly handles?: (intent: string, target: IntentTarget, widget?: string) => boolean;
	readonly variations?:
		| readonly CommandVariation[]
		| ((
				trigger: RegisteredTrigger,
				caller?: CommandCaller,
				signal?: AbortSignal,
		  ) => Promise<readonly CommandVariation[]>)
		| undefined;
	/** `caller` is set if an extension runs it. Studio's own app-wide commands return nothing. */
	readonly run: (trigger: RegisteredTrigger, caller?: CommandCaller, variationId?: string) => Promise<Json> | undefined;
};

/** Whether `text` matches `pattern`, where `*` stands for any characters. Doesn't backtrack, since extensions write them. */
export function matchesName(pattern: string, text: string): boolean {
	const [first = '', ...rest] = pattern.split('*');
	const last = rest.pop();
	if (last === undefined) {
		return text === pattern;
	}
	const end = text.length - last.length;
	let position = first.length;
	if (position > end || !text.startsWith(first) || !text.endsWith(last)) {
		return false;
	}
	for (const part of rest) {
		const index = text.indexOf(part, position);
		if (index === -1 || index + part.length > end) {
			return false;
		}
		position = index + part.length;
	}
	return true;
}

export function matchesIntent(declared: ExtensionIntent, intent: string, { type, entry }: IntentTarget): boolean {
	if (declared.intent !== intent || declared.resource !== type) {
		return false;
	}
	if (declared.resource !== 'entry') {
		return true;
	}
	return (
		entry !== undefined &&
		(declared.types?.some((item) => item === entry.type || item === entry.kind) ?? true) &&
		(declared.name === undefined || matchesName(declared.name, entry.name))
	);
}

/** Studio's own command, or the only extension command. `undefined` when there are several to choose from. */
export function preferredCommand(matches: readonly RegisteredCommand[]): RegisteredCommand | undefined {
	return matches.find((command) => !command.manifest) ?? (matches.length === 1 ? matches[0] : undefined);
}

export function variationItems(
	command: RegisteredCommand,
	trigger: RegisteredTrigger,
	choices: readonly CommandVariation[],
): PaletteItem[] {
	return choices.map((choice) => ({
		id: `variation:${command.id}:${choice.id}`,
		label: choice.name,
		tooltip: choice.description,
		kind: 'Command',
		icon: command.icon,
		run: () => runInteractive(command, trigger, undefined, choice.id),
	}));
}

/** Run a command the user chose, and say so if it fails */
export function runInteractive(
	command: RegisteredCommand,
	trigger: RegisteredTrigger,
	failure = `Couldn’t run ${command.name}`,
	variationId?: string,
): void {
	const choices = command.variations;
	if (choices && variationId === undefined) {
		openCommandPaletteAt({
			label: command.name,
			items: () => (typeof choices === 'function' ? [] : variationItems(command, trigger, choices)),
			load:
				typeof choices === 'function'
					? async (signal) => variationItems(command, trigger, await choices(trigger, undefined, signal))
					: undefined,
		});
		return;
	}
	command.run(trigger, undefined, variationId)?.catch((error: unknown) => {
		toastManager.add({
			type: 'error',
			title: failure,
			description: error instanceof Error ? error.message : String(error),
		});
	});
}

/** Do an intent the user chose, asking which command to use if several extensions have one */
export function runIntent(matches: readonly RegisteredCommand[], request: IntentRequest, label: string): void {
	const preferred = preferredCommand(matches);
	if (preferred) {
		runInteractive(preferred, request);
	} else if (matches.length > 0) {
		openCommandPaletteAt({
			label,
			items: () =>
				matches.map((command) => ({
					id: `intent:${command.id}`,
					label: command.name,
					icon: command.icon,
					kind: 'Command',
					detail: command.manifest?.name,
					tooltip: command.description,
					run: () => runInteractive(command, request),
				})),
		});
	}
}
