# scripts/dev.ps1 - Launch Local AI Writing Studio (Web Browser Mode)
$repoRoot = Split-Path -Parent $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[error] Node.js 18+ is required to run Local AI Writing Studio." -ForegroundColor Red
    Write-Host "        Download it from https://nodejs.org/ and re-run this launcher." -ForegroundColor Yellow
    exit 1
}

& node (Join-Path $repoRoot "scripts\launch.mjs") web @args
exit $LASTEXITCODE
