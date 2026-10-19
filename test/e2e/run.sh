#!/bin/sh
# Browser test of Kreative Studio: server.js with a stub Kompanion and Playwright in one container.
# MODS: a copy of the kreative-studio:local image's /app/node_modules (docker cp kreative-studio:/app/node_modules MODS/).
# PW: a node_modules folder with playwright (Kompanion's web/node_modules works).
# The timeout inside the container ends node itself: the host-side timeout only kills the docker client, which left
# test containers running for a day (STU-PE3, lesson 413).
set -eu
here=$(cd "$(dirname "$0")/../.." && pwd)
: "${MODS:?set MODS to a copy of /app/node_modules}" "${PW:?set PW to a node_modules with playwright}"
exec timeout 600 docker run --rm --memory 2g --cpus 2 -u 1000:1000 -e HOME=/tmp -e PLAYWRIGHT_MODULE=/pw/node_modules/playwright -e UX1 -e UX2 -e SHOTS \
  -v "$here/server.js:/app/server.js:ro" -v "$here/lib:/app/lib:ro" -v "$here/public:/app/public:ro" -v "$here/test:/app/test:ro" \
  -v "$MODS:/app/node_modules:ro" -v "$PW:/pw/node_modules:ro" ${LH:+-v "$LH:/lh/node_modules:ro"} ${OUT:+-v "$OUT:/out"} -w /app mcr.microsoft.com/playwright:v1.63.0-noble timeout 540 node "test/e2e/$1.e2e.js"
