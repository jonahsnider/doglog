// Invite tokens are 32 random bytes encoded as unpadded base64url.
export const inviteTokenPattern = /^[\w-]{43}$/u;
