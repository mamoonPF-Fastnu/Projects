@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\three\package.json" (
    call npm.cmd install
    if errorlevel 1 exit /b 1
)
findstr /c:"0.180.0" "node_modules\three\package.json" >nul
if errorlevel 1 (
    call npm.cmd install
    if errorlevel 1 exit /b 1
)
node server.js
