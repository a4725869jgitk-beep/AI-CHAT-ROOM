@echo off
setlocal
cd /d "%~dp0"
if not defined CHATROOM_PORT set "CHATROOM_PORT=4327"
if not defined CHATROOM_DATA set "CHATROOM_DATA=%LOCALAPPDATA%\AIChatroom\data"
if not defined CHATROOM_OPEN_APP set "CHATROOM_OPEN_APP=1"
if not exist "dist\index.html" (
 echo Run npm ci and npm run build first. Read README.md.
 pause
 exit /b 1
)
if not exist "runtime\node.exe" if exist "runtime\node.exe.part1" (
 powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\assemble-runtime.ps1"
 if errorlevel 1 (
  pause
  exit /b 1
 )
)
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\verify-files.ps1"
if errorlevel 1 (
 pause
 exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\unpack-modules.ps1"
if errorlevel 1 (
 pause
 exit /b 1
)
if exist "runtime\node.exe" (
 "runtime\node.exe" scripts\sqlite-spike.mjs
 if errorlevel 1 (
  pause
  exit /b 1
 )
 "runtime\node.exe" server\start.mjs
) else (
 node scripts\sqlite-spike.mjs
 if errorlevel 1 (
  pause
  exit /b 1
 )
 node server\start.mjs
)
pause
