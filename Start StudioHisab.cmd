@echo off
setlocal
cd /d "%~dp0"
set "MAIL_DATA_DIR=%LOCALAPPDATA%\StudioHisab"
node local-server.js
if errorlevel 1 pause
