# CraftDesk Desktop Launcher
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[error] Node.js 18+ is required to run CraftDesk." -ForegroundColor Red
    Write-Host "        Download it from https://nodejs.org/ and re-run this launcher." -ForegroundColor Yellow
    exit 1
}

& node (Join-Path $PSScriptRoot "scripts\launch.mjs") desktop @args
exit $LASTEXITCODE
