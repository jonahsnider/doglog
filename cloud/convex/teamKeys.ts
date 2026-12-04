import { v } from 'convex/values';
import { query } from './_generated/server';

// Stubs for Studio installs from before team secrets, which crash without them and so can't update. Remove soon.
export const getMine = query({ args: {}, handler: () => null });
export const getVersion = query({ args: { keyVersion: v.number() }, handler: () => null });
export const listPendingJoins = query({ args: {}, handler: () => [] });
