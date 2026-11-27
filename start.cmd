@echo off
rem Start the game (Windows): double-click this file, or run start.cmd in a terminal.
rem Checks what is needed, downloads the game files on the first run, builds and starts the server.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo PROBLEM: Node.js is not installed ^(version 20 or newer is needed^).
  echo.
  echo   winget install --id OpenJS.NodeJS.LTS -e
  echo   or download the LTS installer from https://nodejs.org
  echo.
  echo Then CLOSE this window, open a new one and run start.cmd again.
  pause
  exit /b 2
)
node tools\start.mjs %*
if errorlevel 1 pause
