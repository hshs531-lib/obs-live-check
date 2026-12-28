# 製作 Store 用的安裝套件。用法：pack.ps1 <編譯輸出資料夾> <套件輸出路徑>
param([string]$Out, [string]$Msix)
$ErrorActionPreference = 'Stop'
$kit = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\10.*\x64\makeappx.exe' | Sort-Object FullName | Select-Object -Last 1
$pri = Join-Path $kit.DirectoryName 'makepri.exe'; $dir = Join-Path ([IO.Path]::GetTempPath()) ('msix' + [guid]::NewGuid()); New-Item -ItemType Directory $dir | Out-Null
Copy-Item "$Out/ObsLiveCheck.exe" $dir; Get-ChildItem $Out -Recurse -Include Microsoft.Web.WebView2.Core.dll, Microsoft.Web.WebView2.WinForms.dll | Select-Object -Unique | Copy-Item -Destination $dir -Force
Copy-Item (Get-ChildItem $Out -Recurse -Filter WebView2Loader.dll | Where-Object { $_.FullName -match 'x64' } | Select-Object -First 1).FullName $dir
Copy-Item "$PSScriptRoot/AppxManifest.xml" $dir; Copy-Item "$PSScriptRoot/Assets" $dir -Recurse
Push-Location $dir; & $pri createconfig /cf priconfig.xml /dq zh-Hant /o | Out-Null; & $pri new /pr $dir /cf priconfig.xml /of resources.pri /o | Out-Null; Remove-Item priconfig.xml; Pop-Location
if (-not (Test-Path "$dir/WebView2Loader.dll")) { throw '缺少 WebView2Loader.dll' }
& $kit.FullName pack /d $dir /p $Msix /o | Select-Object -Last 1; if ($LASTEXITCODE) { throw '打包失敗' }
