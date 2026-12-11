#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"

if ! command -v node >/dev/null 2>&1; then
    echo "[error] Node.js 18+ is required to run Local AI Writing Studio." >&2
    echo "        Install Node.js from https://nodejs.org/ and re-run this launcher." >&2
    exit 1
fi

exec node "$SCRIPT_DIR/scripts/launch.mjs" desktop "$@"
