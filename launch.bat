@echo off
title Image Multicropper
echo Starting Image Multicropper...
echo The app will launch in your default browser automatically.
echo.

where npm >nul 2>&1
if errorlevel 1 (
    if exist "C:\Program Files\nodejs\npm.cmd" (
        set "PATH=C:\Program Files\nodejs;%PATH%"
    ) else if exist "%LocalAppData%\Programs\nodejs\npm.cmd" (
        set "PATH=%LocalAppData%\Programs\nodejs;%PATH%"
    )
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js / npm was not found on this system.
    echo Please install Node.js LTS from https://nodejs.org or run:
    echo   winget install -e --id OpenJS.NodeJS.LTS
    echo.
    pause
    exit /b 1
)

call npm run dev -- --host --open
pause
