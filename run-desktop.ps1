# Local AI Writing Studio Desktop Launcher
$root = $PSScriptRoot
Write-Host "======================================================" -ForegroundColor Cyan
Write-Host "Starting Local AI Writing Studio Desktop App..." -ForegroundColor Cyan
Write-Host "======================================================" -ForegroundColor Cyan

# 1. Start Python FastAPI Backend in background (no artificial sleep; frontend polls /health)
Write-Host "[1/2] Launching Python FastAPI Backend on http://127.0.0.1:8000..." -ForegroundColor Green
$pythonExe = Join-Path $root "backend\.venv\Scripts\python.exe"
$backend = Start-Process -FilePath $pythonExe -ArgumentList "-m uvicorn app.main:app --host 127.0.0.1 --port 8000 --app-dir backend --reload" -WorkingDirectory $root -PassThru

# 2. Start Tauri Desktop App immediately in parallel
try {
    Write-Host "[2/2] Launching Tauri Desktop Window..." -ForegroundColor Green
    Set-Location (Join-Path $root "frontend")
    npm run tauri dev
} finally {
    if ($backend -and !$backend.HasExited) {
        Write-Host "Shutting down backend server..." -ForegroundColor Yellow
        Stop-Process -Id $backend.Id -Force -ErrorAction SilentlyContinue
    }
}
