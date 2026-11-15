#!/usr/bin/env bash
set -e

echo "Starting Local AI Writing Studio Development Environment..."

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
REPO_ROOT="$(dirname "$DIR")"

cleanup() {
    echo "Stopping backend..."
    if [ -n "$BACKEND_PID" ]; then
        kill "$BACKEND_PID" 2>/dev/null || true
    fi
}
trap cleanup EXIT INT TERM

# Start Backend in background
echo "Starting Backend on http://localhost:8000..."
(cd "$REPO_ROOT/backend" && uv run uvicorn app.main:app --reload --port 8000) &
BACKEND_PID=$!

# Start Frontend in foreground
echo "Starting Frontend on http://localhost:5173..."
(cd "$REPO_ROOT/frontend" && npm run dev)
