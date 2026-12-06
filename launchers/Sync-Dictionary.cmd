@echo off
setlocal
chcp 65001 >nul
title Antigravity Liquid Glass - Sync Community Dictionary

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

echo [Antigravity Liquid Glass] Syncing latest community localization dictionary...
"%NODE_EXE%" "%PROJECT_ROOT%\src\i18n\sync-dict.mjs"
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if "%EXIT_CODE%"=="0" (
  echo [Antigravity Liquid Glass] Dictionary sync and offline bundle build succeeded.
) else (
  echo [Antigravity Liquid Glass] Dictionary sync failed ^(code %EXIT_CODE%^). Local offline cache remains intact.
)

popd
pause
exit /b %EXIT_CODE%
