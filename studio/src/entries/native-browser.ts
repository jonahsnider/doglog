declare const webkit: {
	messageHandlers: { revealEntry?: { postMessage(input: { pane: string; name: string }): void } };
};

/** Whether widgets run inside a native app, which has its own entry browser */
export const nativeEntryBrowser = import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1';

export const canBrowseNativeEntries = () => webkit.messageHandlers.revealEntry !== undefined;

/** Edit a pane's entries in the native entry browser, scrolled to `name` if it's given. Without a source, the app asks for a log instead. */
export function browseNativeEntries(pane: string, name = ''): void {
	webkit.messageHandlers.revealEntry?.postMessage({ pane, name });
}
