@echo off
title Local AI Writing Studio Launcher
echo ======================================================
echo Starting Local AI Writing Studio Desktop App...
echo ======================================================

echo [1/2] Starting Python FastAPI backend on http://127.0.0.1:8000 ...
start "Writing Studio Backend" cmd /k "cd /d "%~dp0" && backend\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --app-dir backend --reload"

echo [2/2] Launching Tauri Desktop Window...
timeout /t 2 /nobreak > nul
cd /d "%~dp0frontend"
npm run tauri dev
