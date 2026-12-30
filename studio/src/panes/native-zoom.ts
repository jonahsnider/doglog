declare const webkit: {
	messageHandlers: { zoomPane?: { postMessage(input: { pane: string }): void } };
};

/** Zoom or restore a pane in a native app. The app saves the zoom with the original dashboard, then shows it here and in the panes it draws. */
export function zoomNativePane(pane: string): void {
	webkit.messageHandlers.zoomPane?.postMessage({ pane });
}
