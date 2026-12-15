import { createContext } from 'react';

/**
 * Whether the pane has been hovered or focused. A dashboard mounts every pane at once, so what can only be used once a
 * pane is, ex. its buttons' tooltips and its entries' dragging, waits until then.
 */
export const PaneInteractedContext = createContext(true);

/** Keeps temporary widget controls available while their pane's context menu is open. */
export const PaneMenuOpenContext = createContext(false);
