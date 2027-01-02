#!/usr/bin/env bash
set -euo pipefail

# PR checkouts have the base as their first parent. A push can span multiple commits.
if [[ "$BASE" == 0000000000000000000000000000000000000000 ]]; then
  # First push to a branch.
  BASE=$(git hash-object -t tree /dev/null)
elif ! git cat-file -e "$BASE^{commit}"; then
  git fetch --no-tags --depth=1 --filter=blob:none origin "$BASE"
fi

check() {
  local job=$1
  shift
  if ! git diff --quiet --no-renames "$BASE" HEAD -- .github/check-inputs.sh "$WORKFLOW" "$@"; then
    echo "$job=true" >>"$GITHUB_OUTPUT"
  fi
}

shared=(package.json pnpm-lock.yaml pnpm-workspace.yaml patches vite.config.ts)
check lockfile package.json '*/package.json' pnpm-lock.yaml pnpm-workspace.yaml patches
check doglog lib test-project gradle gradlew gradle.properties settings.gradle version.txt vendordep.json \
  LICENSE packages/log-formula/fixtures
check docs "${shared[@]}" docs .vale .vale.ini mise.toml CHANGELOG.md version.txt vendordep.json \
  studio/src/desktop/downloads.ts studio/public/logo.svg studio/public/screenshots cloud/convex/http.ts
check rust "${shared[@]}" studio/test-fixtures/log-formats.json rust-toolchain.toml studio/src-tauri studio/src/commands/menu-commands.json \
  studio/package.json studio/vite.config.ts
check python studio/scripts/field3d
check logs "${shared[@]}" packages/logs
check formula "${shared[@]}" packages/log-formula
check extension_sdk "${shared[@]}" packages/extension-sdk
check embed "${shared[@]}" packages/doglog-studio-embed
check dashboards "${shared[@]}" packages/dashboards packages/log-formula
check benchmarks "${shared[@]}" packages/dashboards/src/data packages/dashboards/src/three packages/dashboards/package.json \
  packages/log-formula studio/src/data studio/src/sharing/topics.ts studio/package.json studio/vite.config.ts \
  'studio/tsconfig*.json' studio/store-listing/manifest-screenshots.json ':(exclude)**/*.test.*'
# The Worker renders Studio link previews, and Convex parses log names with Studio's parser.
check cloud "${shared[@]}" cloud packages/dashboards packages/log-formula studio/package.json \
  studio/src/link-previews studio/public/logo.svg packages/logs studio/src/extensions/manifest.ts studio/src/extensions/alias-order.ts
check studio "${shared[@]}" studio packages cloud knip.config.ts
