import { createContext } from 'react';
import type { Placement } from '../../../packages/extension-sdk/src/protocol';

/** Where a widget is shown, a dashboard pane unless a page provides its name and location */
export const PlacementContext = createContext<Placement & { name?: string }>({ type: 'pane' });
