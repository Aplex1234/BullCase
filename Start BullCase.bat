@echo off
setlocal
title BullCase
cd /d "%~dp0"
if not exist "scripts\launch.mjs" (
  echo Unzip the whole folder first, then open "Start BullCase" from inside it.
  pause
  exit /b 1
)
call :check && goto run
if exist ".node\node.exe" set "PATH=%~dp0.node;%PATH%"
call :check && goto run

echo BullCase needs Node.js, which isn't on this computer yet.
echo A private copy from nodejs.org will be saved in this folder. Nothing else is changed.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\get-node.ps1"
if errorlevel 1 (
  echo.
  echo The download didn't work. You can install Node.js from https://nodejs.org and try again.
  pause
  exit /b 1
)
set "PATH=%~dp0.node;%PATH%"

:run
node "scripts\launch.mjs" %*
if errorlevel 1 pause
exit /b

:check
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" >nul 2>nul
exit /b
