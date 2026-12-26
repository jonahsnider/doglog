#!/bin/sh
set -eu
if [ -z "${CI_ARCHIVE_PATH:-}" ] || [ -z "${SENTRY_AUTH_TOKEN:-}" ]; then exit 0; fi

cd "$CI_PRIMARY_REPOSITORY_PATH/studio"
PATH="$(brew --prefix node@26)/bin:$PATH"
pnpm exec sentry debug-files upload jonah-snider/doglog-studio "$CI_ARCHIVE_PATH/dSYMs" || echo "warning: Sentry dSYM upload failed"
