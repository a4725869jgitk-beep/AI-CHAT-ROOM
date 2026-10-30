# Portable package: unpack runtime\node_modules.tar.gz (checked against its SHA-256) with Windows' built-in tar.
# Done once; a marker file records the archive hash. A partial node_modules (e.g. an interrupted Explorer unzip)
# is renamed aside, never deleted.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$tgz = Join-Path $root 'runtime\node_modules.tar.gz'
$meta = Join-Path $root 'runtime\node_modules.sha256'
$target = Join-Path $root 'node_modules'
$marker = Join-Path $target '.portable-complete'
if (!(Test-Path -LiteralPath $tgz)) { exit 0 }
$expected = ((Get-Content -LiteralPath $meta -Raw).Trim() -split '\s+')[0].ToLower()
if ((Test-Path -LiteralPath $marker) -and ((Get-Content -LiteralPath $marker -Raw).Trim() -eq $expected)) { exit 0 }
Write-Host '第一次啟動：正在解開執行套件（約 10～30 秒）…'
$hash = (Get-FileHash -LiteralPath $tgz -Algorithm SHA256).Hash.ToLower()
if ($hash -ne $expected) { Write-Host '執行套件 runtime\node_modules.tar.gz 的 SHA-256 不符，可能下載或解壓不完整。請重新解壓整個 zip。'; exit 1 }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$tmp = Join-Path $root 'node_modules.unpacking'
if (Test-Path -LiteralPath $tmp) { Rename-Item -LiteralPath $tmp -NewName ('node_modules.unpacking-old-' + $stamp) }
New-Item -ItemType Directory -Path $tmp | Out-Null
& tar.exe -xzf $tgz -C $tmp
if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath (Join-Path $tmp 'node_modules\fastify\package.json'))) { Write-Host '解開執行套件失敗（tar）。暫存資料夾保留在 node_modules.unpacking，請把畫面截圖給維護者。'; exit 1 }
if (Test-Path -LiteralPath $target) { Rename-Item -LiteralPath $target -NewName ('node_modules.partial-' + $stamp); Write-Host ('原本不完整的 node_modules 已改名保留為 node_modules.partial-' + $stamp + '（可自行刪除）') }
Move-Item -LiteralPath (Join-Path $tmp 'node_modules') -Destination $target
Remove-Item -LiteralPath $tmp
Set-Content -LiteralPath $marker -Value $expected -Encoding ascii
Write-Host 'PASS 執行套件已解開，SHA-256 相符。'
