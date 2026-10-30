# Portable package: on first start, confirm every file from the zip is present and intact
# (runtime\MANIFEST-SHA256.txt lists path + SHA-256). Read-only; nothing is changed except the marker.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$manifest = Join-Path $root 'runtime\MANIFEST-SHA256.txt'
$marker = Join-Path $root 'runtime\.files-verified'
if (!(Test-Path -LiteralPath $manifest)) { exit 0 }
$mhash = (Get-FileHash -LiteralPath $manifest -Algorithm SHA256).Hash.ToLower()
if ((Test-Path -LiteralPath $marker) -and ((Get-Content -LiteralPath $marker -Raw).Trim() -eq $mhash)) { exit 0 }
Write-Host '第一次啟動：核對解壓縮後的檔案…'
$bad = New-Object System.Collections.Generic.List[string]
foreach ($line in [IO.File]::ReadAllLines($manifest)) {
 if ($line.Length -lt 67) { continue }
 $want = $line.Substring(0, 64); $rel = $line.Substring(66)
 $path = Join-Path $root ($rel -replace '/', '\')
 if (!(Test-Path -LiteralPath $path)) { $bad.Add('缺少 ' + $rel); continue }
 if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLower() -ne $want) { $bad.Add('內容不符 ' + $rel) }
}
if ($bad.Count -gt 0) {
 Write-Host ('解壓縮不完整：' + $bad.Count + ' 個檔案有問題，例如：')
 $bad | Select-Object -First 10 | ForEach-Object { Write-Host ('  ' + $_) }
 Write-Host '請用新的空資料夾重新解壓整個 zip（或在 PowerShell 執行：tar -xf 壓縮檔.zip -C 目標資料夾）。'
 exit 1
}
Set-Content -LiteralPath $marker -Value $mhash -Encoding ascii
Write-Host 'PASS 檔案完整。'
