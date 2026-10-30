@echo off
rem Agent.cmd - command-line control of AI Chatroom for AI agents and scripts.
rem Prints one line of JSON per call on stdout; preparation messages go to stderr.
rem Run "Agent.cmd help" for the command list. Read docs\AGENT-INSTALL.md first.
setlocal
cd /d "%~dp0"
if not defined CHATROOM_PORT set "CHATROOM_PORT=4327"
if not defined CHATROOM_DATA set "CHATROOM_DATA=%LOCALAPPDATA%\AIChatroom\data"
if not exist "dist\index.html" (
 echo {"ok":false,"error":"NOT_BUILT","hint":"Source checkout: run npm ci and npm run build first."}
 exit /b 1
)
if not exist "runtime\node.exe" if exist "runtime\node.exe.part1" (
 powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\assemble-runtime.ps1" 1>&2
 if errorlevel 1 (
  echo {"ok":false,"error":"PREPARE_FAILED","hint":"runtime\\node.exe could not be assembled; see stderr and docs/TROUBLESHOOTING.md."}
  exit /b 1
 )
)
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\verify-files.ps1" 1>&2
if errorlevel 1 (
 echo {"ok":false,"error":"PREPARE_FAILED","hint":"The unzipped files are incomplete; see stderr and docs/TROUBLESHOOTING.md."}
 exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\unpack-modules.ps1" 1>&2
if errorlevel 1 (
 echo {"ok":false,"error":"PREPARE_FAILED","hint":"Packages could not be unpacked; see stderr and docs/TROUBLESHOOTING.md."}
 exit /b 1
)
if exist "runtime\node.exe" (
 "runtime\node.exe" scripts\agent.mjs %*
) else (
 node scripts\agent.mjs %*
)
exit /b %errorlevel%
