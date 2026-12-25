#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
output=${1:-ios/Renderer}
export NODE_ENV=production VITE_DOGLOG_IOS_RENDERER=1 DOGLOG_EMBED=1 SENTRY_AUTH_TOKEN=''
# The system sign-in sheet uses the public website, so use the same Cloud deployment as desktop releases.
export VITE_CONVEX_URL=https://convex.doglog.studio
pnpm exec vp build --outDir "$output/embed" --emptyOutDir
cp public/logo.svg public/favicon.svg "$output/"
node ios/sample.mjs "$output"
node ios/widget-icons.ts "$output"
