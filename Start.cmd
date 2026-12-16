@echo off
setlocal
title Workflow Kit - Preview 5
echo Workflow Kit Preview 5 - Close DSH before making changes.
set "NODE_OPTIONS="
set "NODE_PATH="
set "DSH=%LOCALAPPDATA%\Programs\DeepSeek Harness\DeepSeek Harness.exe"
if exist "%DSH%" (
    set "ELECTRON_RUN_AS_NODE=1"
    "%DSH%" "%~dp0setup.cjs" --interactive
) else if exist "%ProgramFiles%\nodejs\node.exe" (
    "%ProgramFiles%\nodejs\node.exe" "%~dp0setup.cjs" --interactive
) else (
    echo Use Node.js 24 and run node setup.cjs --interactive from this folder.
    pause
    exit /b 1
)
set "STATUS=%ERRORLEVEL%"
pause
exit /b %STATUS%
