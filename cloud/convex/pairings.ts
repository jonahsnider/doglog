import { query } from './_generated/server';

// Stub for Studio installs from before team secrets, which crashes without it and so can't update. Remove soon.
export const getMine = query({ args: {}, handler: () => null });
