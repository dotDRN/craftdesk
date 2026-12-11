# Production Build Script for CraftDesk (Windows)
# Produces a self-contained installer where the UI launches instantaneously
# and the bundled local Python backend starts asynchronously in the background.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$backendDir = Join-Path $root "backend"
$frontendDir = Join-Path $root "frontend"
$tauriResourcesBackend = Join-Path $frontendDir "src-tauri\resources\backend"
$pythonExe = Join-Path $backendDir ".venv\Scripts\python.exe"

Write-Host "======================================================" -ForegroundColor Cyan
Write-Host "Building CraftDesk (Production)" -ForegroundColor Cyan
Write-Host "======================================================" -ForegroundColor Cyan

if (!(Test-Path $pythonExe)) {
    throw "Backend virtualenv not found at $pythonExe"
}

# 1. Ensure PyInstaller is available
Write-Host "[1/3] Checking PyInstaller in backend venv..." -ForegroundColor Green
& $pythonExe -m PyInstaller --version 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Installing PyInstaller..." -ForegroundColor Yellow
    if (Get-Command uv -ErrorAction SilentlyContinue) {
        Push-Location $backendDir
        uv pip install pyinstaller
        Pop-Location
    } else {
        & $pythonExe -m pip install pyinstaller
    }
}

# 2. Bundle FastAPI backend with --onedir for instant cold-start (avoids --onefile temp extraction lag)
Write-Host "[2/3] Bundling FastAPI backend sidecar..." -ForegroundColor Green
$pyDist = Join-Path $backendDir "dist_sidecar"
$pyWork = Join-Path $backendDir "build_sidecar"
if (Test-Path $pyDist) { Remove-Item -Recurse -Force $pyDist }
if (Test-Path $pyWork) { Remove-Item -Recurse -Force $pyWork }
if (Test-Path $tauriResourcesBackend) { Remove-Item -Recurse -Force $tauriResourcesBackend }

Push-Location $backendDir
& $pythonExe -m PyInstaller `
    --noconfirm `
    --clean `
    --onedir `
    --noconsole `
    --name "writing-studio-backend" `
    --distpath $pyDist `
    --workpath $pyWork `
    --paths $backendDir `
    --add-data "prompts;prompts" `
    --collect-all "aiosqlite" `
    --collect-all "sqlalchemy" `
    --collect-all "uvicorn" `
    --collect-all "fastapi" `
    --collect-all "pydantic_settings" `
    run_server.py
if ($LASTEXITCODE -ne 0) {
    Pop-Location
    throw "PyInstaller backend build failed"
}
Pop-Location

New-Item -ItemType Directory -Force -Path $tauriResourcesBackend | Out-Null
Copy-Item -Recurse -Force (Join-Path $pyDist "writing-studio-backend\*") $tauriResourcesBackend

# 3. Build frontend + Tauri desktop bundle with embedded backend resources
Write-Host "[3/3] Building Tauri desktop installer..." -ForegroundColor Green
Push-Location $frontendDir
npm run tauri build -- --config src-tauri/tauri.prod.conf.json
if ($LASTEXITCODE -ne 0) {
    Pop-Location
    throw "Tauri production build failed"
}
Pop-Location

Write-Host "Production build complete! Installer output in frontend/src-tauri/target/release/bundle/" -ForegroundColor Cyan
