@echo off
setlocal
title Local AI Writing Studio

where node >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [error] Node.js 18+ is required to run Local AI Writing Studio.
    echo         Download it from https://nodejs.org/ and re-run this launcher.
    set "EXIT_CODE=1"
    goto :check_pause
)

node "%~dp0scripts\launch.mjs" desktop %*
set "EXIT_CODE=%ERRORLEVEL%"

:check_pause
if %EXIT_CODE% NEQ 0 (
    echo %cmdcmdline% | find /i "%~0" >nul
    if %ERRORLEVEL% EQU 0 (
        echo.
        pause
    )
)

exit /b %EXIT_CODE%
