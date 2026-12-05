// Which Studio builds Cloud still works with, see the shared-dashboards spec's outdated Studio
import { query } from './_generated/server';

/**
 * Bump when Cloud stops working with released Studio builds, ex. when a Convex function Studio calls is removed or
 * changes incompatibly, or the dashboard sync protocol does. Studio built with a lower value stops syncing and asks to
 * be updated, so its edits wait like offline edits instead of reaching the team, see `cloud-background.tsx` in Studio.
 */
export const cloudCompatibility = 1;

/** The lowest `cloudCompatibility` a Studio build can have and still sync */
export const get = query({ args: {}, handler: () => cloudCompatibility });
