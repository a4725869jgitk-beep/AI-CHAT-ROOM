@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
if not defined CHATROOM_DATA set "CHATROOM_DATA=%LOCALAPPDATA%\AIChatroom\data"
if not defined CHATROOM_PORT set "CHATROOM_PORT=4327"
if exist "runtime\node.exe" (
 "runtime\node.exe" scripts\phone-setup.mjs
) else (
 node scripts\phone-setup.mjs
)
pause
