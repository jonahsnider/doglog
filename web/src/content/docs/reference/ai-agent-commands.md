---
title: AI agent commands
description: The commands AI agents can run in DogLog Studio and DogLog Cloud, and where each one is available.
# Unlisted until Studio launches: not in the sidebar, site search, or search engines
# This page is kept by hand. When commands are added, renamed, or removed, update it from
# studio/src/agent/commands.ts (Studio) and cloud/convex/mcp.ts (Cloud).
sidebar:
  hidden: true
pagefind: false
head:
  - tag: meta
    attrs:
      name: robots
      content: noindex
---

AI agents run commands through one of three connections. To set one up, see [Connecting an AI agent](/guides/connecting-an-ai-agent).

| Connection        | Offered through                        | Acts on                                                            |
| ----------------- | -------------------------------------- | ------------------------------------------------------------------ |
| Cloud             | An MCP server                          | Your team's Cloud data                                             |
| Studio desktop    | An MCP server and the `doglog` command | The window focused last, or one the agent picks with `window_list` |
| Studio on the web | WebMCP                                 | The tab it runs in                                                 |

Commands don't return the values in a log, except the preview values from `computed_check` and `computed_set`.

## Availability

| Commands                                                                                                                                  | Cloud | Studio desktop | Studio on the web |
| ----------------------------------------------------------------------------------------------------------------------------------------- | :---: | :------------: | :---------------: |
| `run_list`, `run_get`, `run_update`, `run_delete`                                                                                         |   ✓   |                |                   |
| `file_list`, `file_get`, `file_update`, `file_delete`                                                                                     |   ✓   |                |                   |
| `robot_list`, `robot_get`, `robot_update`, `robot_delete`                                                                                 |   ✓   |                |                   |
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

## Differences between connections

- Cloud's dashboard commands act only on the team's Cloud dashboards. Studio's act on every dashboard in the window, including the Cloud team's under Shared when Studio is signed in to Cloud.
- Cloud's `dashboard_update` can't share or stop sharing a dashboard.
- Cloud teams with end-to-end encryption get only the `run_` and `file_` commands.
- On the web, `source_update` opens logs by URL only, not by file path.

## The `doglog` command

`doglog` runs each command as `doglog <resource> <action>`, with the command's inputs as flags. When no Studio window is open, it opens one.

```sh
doglog dashboard list
doglog timeline update --help
```

Add `--json-output` to print the result as JSON.
