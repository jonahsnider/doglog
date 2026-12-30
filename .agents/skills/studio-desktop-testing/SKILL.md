---
name: studio-desktop-testing
description: Use when testing Studio desktop behavior that requires Tauri.
---

# Test Studio on desktop

Use Tauri for checks the web app can't cover. Reuse an existing dev window for this worktree or run `pnpm tauri dev` in `studio`. Its port 5173 serves a Tauri-specific build that can't run standalone.

Prefer Tauri MCP, then `agent-desktop`. Stop only sessions you started.
