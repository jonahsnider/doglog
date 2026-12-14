#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# Use a separate output directory so the website build and the simulator can coexist.
export NODE_ENV=production VITE_DOGLOG_IOS_RENDERER=1 DOGLOG_EMBED=1 SENTRY_AUTH_TOKEN=''
# The system sign-in sheet uses the public website, so use the same Cloud deployment as desktop releases.
export VITE_CONVEX_URL=https://convex.doglog.studio
pnpm exec vp build --outDir ios/Renderer/embed --emptyOutDir
cp public/logo.svg public/favicon.svg ios/Renderer/
node ios/sample.mjs
