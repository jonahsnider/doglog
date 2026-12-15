# Team dashboard storage rollout

1. Deploy the Worker first. It accepts both ticket types in the existing namespace. The original objects use the name `teamId:dashboardId`. Team objects use just `teamId`. Verify that an existing client can still sync.
2. Deploy Convex with compatibility level 2, then publish Studio. Earlier builds pause Cloud sync and keep local edits until updated. Presence stays on Convex. New dashboards start in team storage. For existing dashboards, the first subscription or hosted command freezes the original object and closes its sockets before reading any updates. The team object verifies each copied page against the stored bytes. It commits the epoch with the final page and any staged snapshot. Until then, a retry resumes from the last committed sequence.
3. Check that two updated devices can exchange edits, reconnect from saved cursors and open an existing encrypted dashboard. Once copying starts, keep the new Worker and team routing in place. Rolling back to an old writer could fork the history. Recover by fixing forward or reconciling the team object's newer writes before switching back.

## Finish inactive teams

Run from `cloud` against the intended deployment. The default action checks up to ten rows and reports `checked`, `pending` and `next`. It does not freeze sources. Pass the returned `next` as `cursor` until it is null, summing pending counts across all pages.

```sh
pnpm exec convex run --prod cloudDashboards:backfill '{}'
pnpm exec convex run --prod cloudDashboards:backfill '{"cursor":"<next>"}'
```

After approval for the production migration, repeat from the beginning with `"apply":true` on every page. This freezes remaining originals and copies them, including dashboards whose teams have gone inactive. Retry a failed page with the same cursor. Run the full check again without `apply`.

## Remove transition code

- Retire the original WebSocket route, ticket audience and agent request shape after compatibility level 2 is live, earlier issuers and in-flight operations have drained, and the last original ticket has expired. Allow the ten-minute ticket lifetime plus clock skew. Confirm old sockets have closed.
- Retire the copy path and backfill action after a complete check reports zero pending and no errors. The epoch marker records completed copies even if newer edits or compaction have since changed the data. Keep the existing SQL migration history and team object names.
- Retain the frozen originals and deletion routing until cleanup is approved and verified. They can contain team data, so team deletion and secret resets must still reach them while they exist. Remove the original-object references only after cleanup.
