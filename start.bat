@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found. Install it from https://nodejs.org
  pause
  exit /b
)
echo Starting... keep this window open.
if not "%1"=="quiet" set OPEN_BROWSER=1
node server.js
pause
