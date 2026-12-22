@echo off
setlocal
cd /d "%~dp0" || exit /b 1
node "%~dp0text-tools.cjs"
if errorlevel 1 pause
endlocal
