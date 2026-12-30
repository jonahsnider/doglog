---
name: studio-web-testing
description: Use when running Studio in a browser, opening a test log or capturing web screenshots.
---

# Test Studio on the web

Start shared UI checks in the web app. Reuse `https://doglog.studio.localhost` or `http://localhost:5173` if it serves this worktree. Otherwise run `pnpm dev` in `studio`.

- Load a log without the file picker via `?log=/@fs/<absolute path to a repo .wpilog>` (dev only). Check the console for load errors.
- Prefer built-in browser tools. Use Safari WebDriver MCP for WebKit, `playwright-cli -s=yourfeature` as an alternative and `agent-browser --session yourfeature` as a last resort.
- For screenshots the user will share, capture a full-resolution PNG. Built-in JPEGs suffice for development.
