# AGENTS.md

DogLog is a logging library for FRC teams using Java.
DogLog Studio is a web, desktop, and mobile app for reviewing and analyzing logs.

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
- Follow `studio/DESIGN.md` for UI patterns (components, styling, color, motion), and update it when a pattern changes
  - Patterns shared by every Team 581 app live in the `team581-design` skill from `@team581/astryx-theme`, change those there instead
- Apply and verify Studio changes across web, desktop, iOS and Android. Start with the user request and the relevant OpenSpec scenario. No platform is the permanent reference.
  - Follow the affected task from its entry point through the result, including unchanged implementations. Fix the same root cause wherever it occurs unless the user limits scope.
  - Compare the same representative data, permissions and actions on each applicable platform. Check intermediate states and the result. For visual changes, compare populated screenshots side by side. Report what ran on each platform and any gaps. Builds and empty screens alone leave the workflow unverified.
  - Preserve native presentation and established exceptions. For new differences in capabilities, navigation, information architecture, defaults, terminology or behavior, document the scope, rationale and a scenario in the owning spec. A missing implementation alone doesn't justify an exception. Flag unresolved product decisions before narrowing a requirement.
  - Reuse shared logic where practical. For separate implementations, prefer a shared example under `studio/test-fixtures` with assertions in each platform's tests.
- If you are the independent reviewer running `$self-review` for a Studio workflow or spec change, also read and apply [.agents/skills/studio-parity-review/SKILL.md](.agents/skills/studio-parity-review/SKILL.md). Do this in the same fresh review, including when only one platform changed.
- Use each platform's standard components and interaction patterns by default, especially for navigation, lists, search, settings, menus, and dialogs. Reserve custom controls for needs the platform doesn't cover, such as robot visualizations and log playback.
- Use Material 3 Expressive for Android UI, including the theme, motion, and interactive components.
- Run `pnpm check:dev` in `studio` to check your changes, it adds a React Doctor scan of changed files to `pnpm check`
  - If React Doctor fails from unstaged changes run a plain `pnpm check`
- Dashboards, widget definitions, and agent commands that Cloud shares with Studio are in `packages/dashboards`
  - Keep it free of React, stores, and anything kept on the device, Cloud's Worker loads it
  - Run `pnpm check` and `pnpm test` in it
- When finishing a particularly impressive feature, ask if `studio/src/changelog/changelog.ts` should be updated to mention it

### Testing web app

Ideally, most changes can be validated through the web app.

1. Check if a dev server is already running at `https://doglog.studio.localhost` or `http://localhost:5173`
2. If not, start one with `pnpm dev` in the `studio` directory
3. Open a log by adding `?log=<url>` to the page URL, ex. `?log=/@fs/<absolute path to a .wpilog in this repository>`, since the file picker can't be automated (dev server only, errors are logged to the console)
4. Interact with the dev server using built-in browser tools (ex. Codex browser use)
   - If built-in browser tools are broken, use is available as a last-resort fallback `agent-browser --session yourfeature`
   - Safari WebDriver MCP is available for WebKit specific testing
   - `playwright-cli -s=yourfeature` is also an option

Codex's built-in browser screenshots are low-res JPEG images, which is fine for development.
If requested to screenshot a feature for the user to share, render a full resolution PNG instead.

### Testing desktop app

Testing the desktop app is necessary for some features, but should only be used when you can't run the regular dev server.

1. Check if a Tauri dev app window is already open
2. Start a `tauri dev` session for it if not
   - `tauri dev` uses port 5173, which runs the Tauri-specific build rather than the regular Vite site and isn't usable separately
   - Local Rust builds use [Kache](https://github.com/kunobi-ninja/kache) to keep compilation from worktrees fast
3. Use the Tauri MCP to interact, falling back to `agent-desktop` if necessary
4. Once finished, end the `tauri dev` session

### Testing on mobile

Use `agent-device` or the Safari WebDriver MCP to test on mobile device simulators.

- From `studio`, run `pnpm ios:generate` and open `ios/Studio.xcodeproj`. Run the Studio scheme on a simulator or iPhone.
- Debug installs as Studio Dev (`studio.doglog.debug`). Run `pnpm ios:generate` again after changing renderer sources or adding Swift files.
- Use `pnpm ios:build` for simulator builds so worktrees share xcslot build slots.
- Run native tests with `pnpm ios:test -destination 'platform=iOS Simulator,name=<simulator name>'` after generation.
- Format Swift with `swift format --in-place --recursive <path>`, the pre-commit hook and CI only check it

### Testing Cloud

- Cloud's Convex functions are in `cloud/convex` and have a few helper scripts
  - Run `pnpm test:convex` and `pnpm check:convex` to run tests and check types
  - Run `pnpm dev:local` as a long-running process to start a local Convex backend for quick testing.
    - It also runs the Worker in `cloud/worker`, with the secret it shares with Convex from the local deployment's environment variables
  - A cloud dev deployment in `cloud/.env.local` uses a deployed dev Worker instead, run `pnpm deploy:dev-worker` in `cloud` after changing the Worker
- Cloud's Worker is its own package in `cloud/worker`
  - Run `pnpm test` and `pnpm check` in it, `test` covers the dashboard sync Durable Object
- Sign in with a passkey, Apple and Google are disabled locally (but dev credentials can be setup if needed)
  - When automating a browser, add a virtual authenticator first, ex. `playwright-cli run-code` with CDP's `WebAuthn.enable` and `WebAuthn.addVirtualAuthenticator` (`protocol: 'ctap2'`, `transport: 'internal'`, and `hasResidentKey`, `hasUserVerification`, `isUserVerified`, `automaticPresenceSimulation` all true)
- Use `pnpm exec convex <command>` in `cloud` to inspect it while it runs, ex. `convex data teams`
- `pnpm dev:local` also runs a local S3 server (`versitygw`, installed by mise) at an HTTPS `*.localhost` address, and prints its endpoint, bucket, and keys
  - Connect it from the Cloud page as Other S3-compatible, after creating a team
  - Run `pnpm seed:storage` in `cloud` to add generated logs to it in several folder layouts, its files are in `cloud/.convex/s3`

## General development

- Format with `pnpm format:write` from the root, or `pnpm exec vp fmt <files>` for specific files
- Use straight quotes and apostrophes in comments, specs, and agent-facing text such as CLI output and MCP descriptions. Leave Studio UI copy unchanged when applying this rule.
- You may see other changes in the main worktree, try to work around them if possible
