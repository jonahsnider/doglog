import { createContext } from 'react';

/**
 * Whether the pane's buttons have their tooltips. A dashboard mounts every pane's buttons at once and their tooltips
 * are most of them, so they wait until the pane is hovered or focused, before its buttons can be.
 */
export const PaneTooltipsContext = createContext(true);
