# AGENTS.md

DogLog is a logging library for FRC teams using Java.
DogLog Studio is a web, desktop, and mobile app for reviewing and analyzing logs.

## Human approval

Before changing `studio/DESIGN.md`, any `AGENTS.md`, or any agent skill, show the user the proposed diff and wait for their explicit approval. Continue unrelated work while waiting.

## Commits

Use conventional commits with proper scopes.

- `feat`, `perf`, and `fix` for user facing changes
- `docs` for comments and internal docs
- `test` for testing and benchmark changes
- `refactor`, `build`, `style`, and `chore` for other changes

## DogLog

- Prioritize reliability, performance, simplicity, and usability in that order.

## DogLog Studio

- Studio has a stable release. Consider backwards compatibility with released builds and provide migration paths for existing user data when needed
  - Released Studio builds may keep running against Cloud, ex. a phone that hasn't updated
  - When a change removes or incompatibly changes a Convex function or dashboard sync message that released Studio uses, bump `cloudCompatibility` in `cloud/convex/compatibility.ts` in the same change, so older Studio stops syncing and asks to update instead of acting on the team's data
- We use OpenSpec to describe features and expectations for the app
  - Run the validator with `--strict`
- Our workflow is fairly standard, but we don't use their change tracking feature
- When making changes to the app, consider if spec documents should be added or updated
- Do not mention specific products when writing comments/specs, only exception is if it's explicitly necessary (ex. "support AdvantageScope JSON")
- Follow `studio/DESIGN.md` for UI patterns.
- Apply and verify Studio changes across web, desktop, iOS, Android and Systemcore using `studio-parity`. Report what ran on each platform and any gaps.
- For test setup, use the relevant skills: `studio-web-testing`, `studio-desktop-testing`, `studio-mobile-testing` and `studio-cloud-testing`.
- If you are the independent reviewer running `$self-review` for a Studio workflow or spec change, also read and apply [.agents/skills/studio-parity-review/SKILL.md](.agents/skills/studio-parity-review/SKILL.md). Do this in the same fresh review, including when only one platform changed.
- Use each platform's standard components and interaction patterns by default, especially for navigation, lists, search, settings, menus, and dialogs. Reserve custom controls for needs the platform doesn't cover, such as robot visualizations and log playback.
- Use Material 3 Expressive for Android UI, including the theme, motion, and interactive components.
- Run `pnpm check:dev` in `studio` to check your changes, it adds a React Doctor scan of changed files to `pnpm check`
  - If React Doctor fails from unstaged changes run a plain `pnpm check`
- Dashboards, widget definitions, and agent commands that Cloud shares with Studio are in `packages/dashboards`
  - Keep it free of React, stores, and anything kept on the device, Cloud's Worker loads it
  - Run `pnpm check` and `pnpm test` in it
- When finishing a particularly impressive feature, ask if `studio/src/changelog/changelog.ts` should be updated to mention it

## General development

- Format with `pnpm format:write` from the root, or `pnpm exec vp fmt <files>` for specific files
- Use straight quotes and apostrophes in comments, specs, and agent-facing text such as CLI output and MCP descriptions. Leave Studio UI copy unchanged when applying this rule.
- You may see other changes in the main worktree, try to work around them if possible
