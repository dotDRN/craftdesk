# scripts/dev.ps1 - Launch Local AI Writing Studio
Write-Host "Starting Local AI Writing Studio Development Environment..." -ForegroundColor Cyan

$repoRoot = Split-Path -Parent $PSScriptRoot
$backendDir = Join-Path $repoRoot "backend"
$frontendDir = Join-Path $repoRoot "frontend"

# Start Backend in background job
Write-Host "Starting Backend on http://localhost:8000..." -ForegroundColor Green
$backendJob = Start-Job -ScriptBlock {
    param($bDir)
    Set-Location $bDir
    uv run uvicorn app.main:app --reload --port 8000
} -ArgumentList $backendDir

try {
    # Start Frontend in foreground
    Write-Host "Starting Frontend on http://localhost:5173..." -ForegroundColor Green
    Set-Location $frontendDir
    npm run dev
} finally {
    # Clean up backend job on exit
    Write-Host "Stopping Backend..." -ForegroundColor Yellow
    Stop-Job $backendJob -ErrorAction SilentlyContinue
    Remove-Job $backendJob -ErrorAction SilentlyContinue
}
