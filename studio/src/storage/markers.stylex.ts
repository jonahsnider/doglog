import * as stylex from '@stylexjs/stylex';

/** A run in the runs table, whose checkbox and menu show while it's hovered or focused */
export const runRowMarker: ReturnType<typeof stylex.defineMarker> = stylex.defineMarker();
