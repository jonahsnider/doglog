---
name: studio-cloud-testing
description: Use when testing DogLog Cloud, including Convex, the Worker, local passkeys and S3.
---

# Test DogLog Cloud

Run commands from `cloud` unless noted.

- `pnpm dev:local` runs Convex, the Worker with the local deployment's shared secret, and S3 (`versitygw` via mise). Inspect data with `pnpm exec convex data teams`.
- A hosted dev deployment in `.env.local` uses a deployed Worker. After Worker changes, update it with `pnpm deploy:dev-worker`.
- Check Convex with `pnpm test:convex` and `pnpm check:convex`. In `cloud/worker`, run `pnpm test` (includes dashboard sync) and `pnpm check`.

## Local sign-in and storage

Use passkeys. Apple and Google sign-in are disabled by default. For browser automation, call CDP's `WebAuthn.enable` and `WebAuthn.addVirtualAuthenticator` before sign-in. Set `protocol: 'ctap2'`, `transport: 'internal'` and enable `hasResidentKey`, `hasUserVerification`, `isUserVerified` and `automaticPresenceSimulation`.

After creating a team, select Other S3-compatible on the Cloud page. Use the HTTPS endpoint, bucket and keys printed by `pnpm dev:local`. Run `pnpm seed:storage` to populate several log folder layouts under `.convex/s3`.
