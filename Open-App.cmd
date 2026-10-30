@echo off
setlocal
cd /d "%~dp0"
if not defined CHATROOM_PORT set "CHATROOM_PORT=4327"
if exist "runtime\node.exe" (
 "runtime\node.exe" scripts\open-app.mjs
) else (
 node scripts\open-app.mjs
)
if errorlevel 1 pause
