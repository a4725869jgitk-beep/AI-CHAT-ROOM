# 1.0 portable: rebuild runtime\node.exe from the split parts and verify it against Node's official SHA-256.
# Never overwrites an existing node.exe; a failed check removes only the temporary file it just created.
$ErrorActionPreference = 'Stop'
$rt = Join-Path $PSScriptRoot '..\runtime'
$target = Join-Path $rt 'node.exe'
if (Test-Path -LiteralPath $target) { exit 0 }
$parts = @(Get-ChildItem -LiteralPath $rt -Filter 'node.exe.part*' -File | Sort-Object { [int]($_.Name -replace '^node\.exe\.part', '') })
if ($parts.Count -eq 0) { Write-Host '沒有 runtime 分段檔，改用電腦上已安裝的 Node。'; exit 0 }
$meta = (Get-Content -LiteralPath (Join-Path $rt 'node.exe.sha256') -Raw).Trim() -split '\s+'
$expected = $meta[0].ToLower()
$need = [int](($meta | Where-Object { $_ -like 'parts=*' }) -replace 'parts=', '')
if ($parts.Count -ne $need) { Write-Host ("runtime 分段檔不完整：需要 {0} 個，找到 {1} 個。請把 node.exe.part1～part{0} 都放進 runtime 資料夾。" -f $need, $parts.Count); exit 1 }
$tmp = Join-Path $rt 'node.exe.assembling'
if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp }
$out = [IO.File]::Open($tmp, [IO.FileMode]::CreateNew)
try { foreach ($p in $parts) { $b = [IO.File]::ReadAllBytes($p.FullName); $out.Write($b, 0, $b.Length) } } finally { $out.Close() }
$hash = (Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash.ToLower()
if ($hash -ne $expected) { Remove-Item -LiteralPath $tmp; Write-Host 'Node 執行檔 SHA-256 驗證失敗，已放棄組合（分段檔保留未動）。請重新取得分段檔。'; exit 1 }
Rename-Item -LiteralPath $tmp -NewName 'node.exe'
Write-Host 'PASS runtime\node.exe 已組合，SHA-256 與 Node 官方 win-x64 v24.22.0 相符。'
