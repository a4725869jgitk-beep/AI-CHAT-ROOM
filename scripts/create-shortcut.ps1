# 1.0: optional desktop shortcut to this folder's Start.cmd. Never overwrites an existing shortcut.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$desk = [Environment]::GetFolderPath('Desktop')
$lnk = Join-Path $desk 'AI聊天室.lnk'
if (Test-Path -LiteralPath $lnk) { Write-Host "桌面已經有「AI聊天室」捷徑，沒有覆蓋：$lnk"; Write-Host '若要改指向這一版，請先自行把舊捷徑改名或刪除，再執行一次。'; exit 0 }
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = Join-Path $root 'Start.cmd'
$s.WorkingDirectory = $root
$s.IconLocation = (Join-Path $root 'dist\app.ico') + ',0'
$s.Description = 'AI聊天室'
$s.Save()
Write-Host "已建立桌面捷徑：$lnk"
Write-Host "指向：$root\Start.cmd"
