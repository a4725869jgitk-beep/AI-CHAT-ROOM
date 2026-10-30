@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
if not defined CHATROOM_DATA set "CHATROOM_DATA=%LOCALAPPDATA%\AIChatroom\data"
if exist "runtime\node.exe" (
 "runtime\node.exe" scripts\provider-setup.mjs
) else (
 node scripts\provider-setup.mjs
)
pause
