@echo off
setlocal
chcp 65001 >nul
title Antigravity Liquid Glass - Restore Stock Antigravity

set "PROJECT_ROOT=%~dp0.."
pushd "%PROJECT_ROOT%"

set "NODE_EXE="
for /f "delims=" %%I in ('where node.exe 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%I"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE (
  echo [Antigravity Liquid Glass] Node.js ^(^>= 22^) not found in PATH. Please install from https://nodejs.org/
  popd
  pause
  exit /b 1
)

echo [Antigravity Liquid Glass] Restoring stock UI, taskbar/desktop shortcuts, and stopping background daemon...
"%NODE_EXE%" "%PROJECT_ROOT%\src\entry-manager.mjs" --uninstall
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if "%EXIT_CODE%"=="0" (
  echo [Antigravity Liquid Glass] Cleanly restored to 100%% stock Antigravity.
) else (
  echo [Antigravity Liquid Glass] Restore finished with code %EXIT_CODE%.
)

popd
pause
exit /b %EXIT_CODE%
