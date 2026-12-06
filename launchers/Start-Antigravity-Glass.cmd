@echo off
setlocal
chcp 65001 >nul
title Antigravity Liquid Glass Host (Managed Mode)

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

echo [Antigravity Liquid Glass] Starting managed CDP runtime...
"%NODE_EXE%" "%PROJECT_ROOT%\src\host.mjs" --managed
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
  echo.
  echo [Antigravity Liquid Glass] Exited with code %EXIT_CODE%.
  pause
)

popd
exit /b %EXIT_CODE%
