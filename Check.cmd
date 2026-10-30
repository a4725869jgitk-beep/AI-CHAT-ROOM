@echo off
setlocal
cd /d "%~dp0"
echo AI Chatroom - offline self-check (temporary test databases only).
echo No real data, no API keys, no network calls to model providers.
if exist "runtime\node_modules.tar.gz" powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\unpack-modules.ps1"
if not exist "node_modules\fastify\package.json" (
 echo Run Start.cmd once first (it unpacks the bundled packages), or run npm ci in this folder.
 pause
 exit /b 1
)
if exist "runtime\node.exe" (
 "runtime\node.exe" --test --test-reporter=tap test\sessions-devices.test.mjs test\connection-ui.test.mjs test\pwa-offline.test.mjs test\startup-prompt.test.mjs test\system-purge.test.mjs test\media.test.mjs test\contexts.test.mjs test\contexts-multi.test.mjs test\export.test.mjs test\models.test.mjs test\phone.test.mjs test\launcher.test.mjs test\chatroom-members.test.mjs test\system-settings.test.mjs test\system-migration.test.mjs test\agent-cli.test.mjs test\security.test.mjs test\network-config.test.mjs test\persona-roundtrip.test.mjs test\docs.test.mjs
) else (
 node --test --test-reporter=tap test\sessions-devices.test.mjs test\connection-ui.test.mjs test\pwa-offline.test.mjs test\startup-prompt.test.mjs test\system-purge.test.mjs test\media.test.mjs test\contexts.test.mjs test\contexts-multi.test.mjs test\export.test.mjs test\models.test.mjs test\phone.test.mjs test\launcher.test.mjs test\chatroom-members.test.mjs test\system-settings.test.mjs test\system-migration.test.mjs test\agent-cli.test.mjs test\security.test.mjs test\network-config.test.mjs test\persona-roundtrip.test.mjs test\docs.test.mjs
)
if errorlevel 1 (
 echo FAIL self-check. Keep this window's output for troubleshooting (docs\TROUBLESHOOTING.md).
 pause
 exit /b 1
)
echo PASS self-check.
pause
