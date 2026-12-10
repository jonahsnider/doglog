// The Workers runtime's global `Element`, for rewriting HTML, shadows the DOM's `append()`. Studio's modules the agent
// commands import reach DOM code that appends nodes, which never runs in the Worker, so give it back the DOM's overload.
interface Element {
	append(...nodes: (Node | string)[]): void;
}
