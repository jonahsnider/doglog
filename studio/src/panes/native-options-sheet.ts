// Sends the open widget options to the native app, and what the user picks there back to the widget
import type { NativeSection } from '@/panes/native-option-types';

declare const webkit: { messageHandlers: { optionsSheet?: { postMessage(json: string): void } } };

type NativeOptions = {
	pane: string;
	/** Why the options can't be changed */
	note: string | undefined;
	/** The button that opened them in the web view, for a popover */
	anchor: { x?: number; y?: number; width?: number; height?: number } | undefined;
	sections: readonly NativeSection[];
};

let current: NativeOptions | undefined;
let sent = '';

function send(json: string) {
	if (json !== sent) {
		sent = json;
		webkit.messageHandlers.optionsSheet?.postMessage(json);
	}
}

export function showNativeOptions(options: NativeOptions): void {
	current = options;
	// Leaves out what each control does
	send(JSON.stringify(options));
}

/** Keeps the controls, since a field still saves its text while the app's sheet closes */
export function closeNativeOptions(): void {
	send('');
}

/** Uses a value picked in the native app. Returns what's wrong with it, if anything. */
export function setNativeOption(pane: string, id: string, value: unknown): string | null {
	const control =
		current?.pane === pane
			? current.sections.flatMap(({ controls }) => controls).find((other) => other.id === id)
			: undefined;
	if (!control) {
		throw new Error('This widget changed. Reopen its options.');
	}
	return control.set?.(value) ?? null;
}
