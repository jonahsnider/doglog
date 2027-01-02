---
title: AI agent commands
description: The commands AI agents can run in DogLog Studio and DogLog Cloud, and where each one is available.
# This page is kept by hand. When commands are added, renamed, or removed, update it from
# packages/dashboards/src/agent/commands.ts (Studio), packages/dashboards/src/agent/cloud-commands.ts (both), and cloud/convex/mcp.ts (Cloud).
---

AI agents run commands through one of three connections. To set one up, see [Connecting an AI agent](/guides/connecting-an-ai-agent).

| Connection        | Offered through                        | Acts on                                                                                                          |
| ----------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Cloud             | An MCP server                          | Your Cloud account and its team, or the team itself when an admin connected the agent for the whole team         |
| Studio desktop    | An MCP server and the `doglog` command | The window focused last, or one the agent picks with `window_list`, and the Cloud account Studio is signed in to |
| Studio on the web | WebMCP                                 | The tab it runs in, and the Cloud account Studio is signed in to                                                 |

Each command answers with a sentence saying what it did, then its result, if it has one. Commands don't return the values in a log, except the preview values from `computed_check` and `computed_set`, the tunable values from `tunable_list`, and whatever an extension's command returns through `extension_command_run`.

## Availability

| Commands                                                                                                                                  | Cloud | Studio desktop | Studio on the web |
| ----------------------------------------------------------------------------------------------------------------------------------------- | :---: | :------------: | :---------------: |
| `account_get`, `account_update`                                                                                                           |   ✓   |       ✓        |         ✓         |
| `team_get`, `team_create`, `team_update`                                                                                                  |   ✓   |       ✓        |         ✓         |
| `member_list`, `member_create`, `member_update`, `member_delete`                                                                          |   ✓   |       ✓        |         ✓         |
| `invite_get`, `invite_create`, `invite_delete`                                                                                            |   ✓   |       ✓        |         ✓         |
| `storage_get`, `storage_update`, `storage_delete`                                                                                         |   ✓   |       ✓        |         ✓         |
| `run_list`, `run_get`, `run_update`, `run_delete`                                                                                         |   ✓   |       ✓        |         ✓         |
| `file_list`, `file_get`, `file_update`, `file_delete`                                                                                     |   ✓   |       ✓        |         ✓         |
| `robot_list`, `robot_get`, `robot_update`, `robot_delete`                                                                                 |   ✓   |       ✓        |         ✓         |
| `robot_create`                                                                                                                            |       |       ✓        |                   |
| `dashboard_list`, `dashboard_get`, `dashboard_create`, `dashboard_update`, `dashboard_delete`, `dashboard_duplicate`, `dashboard_combine` |   ✓   |       ✓        |         ✓         |
| `pane_create`, `pane_update`, `pane_move`, `pane_delete`                                                                                  |   ✓   |       ✓        |         ✓         |
| `binding_create`, `binding_update`, `binding_delete`                                                                                      |   ✓   |       ✓        |         ✓         |
| `dashboard_capture`, `dashboard_record`                                                                                                   |       | macOS, Windows |                   |
| `window_list`, `window_update`                                                                                                            |       |       ✓        |                   |
| `entry_list`                                                                                                                              |       |       ✓        |         ✓         |
| `computed_list`, `computed_check`, `computed_set`, `computed_delete`                                                                      |       |       ✓        |         ✓         |
| `source_get`, `source_update`, `source_delete`                                                                                            |       |       ✓        |         ✓         |
| `source_export`                                                                                                                           |       |       ✓        |                   |
| `timeline_get`, `timeline_update`                                                                                                         |       |       ✓        |         ✓         |
| `settings_get`, `settings_update`                                                                                                         |       |       ✓        |         ✓         |
| `tunable_list`, `tunable_update`                                                                                                          |       |       ✓        |         ✓         |
| `extension_list`, `extension_get`, `extension_remove`, `extension_publish`                                                                |       |       ✓        |         ✓         |
| `extension_connect`, `extension_disconnect`, `extension_diagnostics`                                                                      |       |       ✓        |         ✓         |
| `extension_command_list`, `extension_command_variations`, `extension_command_run`                                                         |       |       ✓        |         ✓         |
| `extension_install`                                                                                                                       |       |       ✓        |                   |

Agents can't create an account, sign in or out, change sign-in methods, delete the account or the team, see or disconnect connected agents, change end-to-end encryption, or change files in the team's storage.

## Differences between connections

- Cloud only offers the commands the connection can use right now. An account without a team gets the `account_` commands, `team_create`, and `member_create`. Only admins get the commands that change the team, and a connection for the whole team can't change the team, its members, or its storage. Studio offers every command, and a command the account can't use fails and says why.
- Cloud's dashboard commands act only on the team's Cloud dashboards. Studio's act on every dashboard in the window, including the Cloud team's under Shared when Studio is signed in to Cloud.
- Cloud's `dashboard_update` can't share or stop sharing a dashboard.
- Cloud's `robot_` commands act on the team's Cloud robot projects. Studio's also act on robot projects added on the device.
- With end-to-end encryption on, Cloud doesn't offer the `dashboard_`, `pane_`, `binding_`, and `robot_` commands, `invite_get`, or `invite_create`, and can't read or change the storage connection. Studio can, on a device that has the team secret, and shows the invite link to the user instead of giving it to the agent.
- Cloud's `member_create` takes an invite link without the part after `#`, since Cloud never accepts a team secret. Studio's takes the whole link and keeps the secret on the device.
- Cloud's `storage_update` saves the connection without checking it. Studio's checks it first, as the storage settings do.
- Cloud's `file_get` gives a download link. Studio desktop's downloads the file itself and saves it.
- For commands with `hasVariations`, use `extension_command_variations` to find the `variationId` to pass to `extension_command_run`. Listing variations can run extension code with network access.
- `extension_command_run` runs only commands that an active [Studio extension](/studio/extensions/reference#commands) exposes to agents. They can change dashboards and send data over the network.
- On the web, `source_update` opens logs by URL or Cloud run only, not by file path.

## The `doglog` command

`doglog` runs each command as `doglog <resource> <action>`, with the command's inputs as flags. When no Studio window is open, it opens one.

```sh
doglog dashboard list
doglog timeline update --help
```

Add `--json-output` to print only the result, as JSON.
