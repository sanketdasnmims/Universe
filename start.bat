@echo off
rem Starts the simulator on Windows. Needs Node 22 or newer from https://nodejs.org
cd /d "%~dp0frontend"
where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get it from https://nodejs.org then run this again.
  pause
  exit /b 1
)
if not exist node_modules\vite (
  echo First start: downloading what the simulator needs...
  call npm ci
  if errorlevel 1 (
    echo The download failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)
echo Close this window to stop the simulator.
call npm run dev -- --open
pause
