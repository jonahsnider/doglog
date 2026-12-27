#!/usr/bin/env bash
set -euo pipefail

source_tree=${1:-${RAYCAST_ROOT_PATH:?}}
for file in .env .env.local .env.development.local .env.production.local; do
	if [[ -f "$source_tree/studio/$file" && ! -e "studio/$file" ]]; then
		cp "$source_tree/studio/$file" "studio/$file"
	fi
done

pnpm install --frozen-lockfile
