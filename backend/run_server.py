"""Standalone production/desktop server entrypoint for Local AI Writing Studio."""

import os
import sys
from pathlib import Path

# Ensure backend root is importable regardless of working directory or frozen bundle layout
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import uvicorn  # noqa: E402
from app.main import app  # noqa: E402


def main() -> None:
    host = os.environ.get("WRITING_STUDIO_HOST", "127.0.0.1").strip() or "127.0.0.1"
    port_raw = os.environ.get("WRITING_STUDIO_PORT", "8000").strip() or "8000"
    try:
        port = int(port_raw)
    except ValueError:
        port = 8000

    env_mode = os.environ.get("ENVIRONMENT", "production").strip().lower()
    log_level = "warning" if env_mode == "production" else "info"

    uvicorn.run(
        app,
        host=host,
        port=port,
        log_level=log_level,
        access_log=env_mode != "production",
    )


if __name__ == "__main__":
    main()
