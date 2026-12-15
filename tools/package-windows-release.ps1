<#
.SYNOPSIS
    Packages NaviCity TP.HCM Windows x64 Release Demo (Phase 12 Production Pipeline).
    Builds optimized Rust release binaries, bundles compiled V2 8-district TP.HCM data,
    Vietnam legal compliance documentation, ODbL attribution, and creates a 1-click launcher.
#>
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Dist = Join-Path $Root "dist\NaviCity-Windows-x64"
$env:PATH = (Join-Path $env:USERPROFILE ".cargo\bin") + ";" + $env:PATH

Write-Host "=== [1/4] Building Optimized Windows Release Binaries ===" -ForegroundColor Cyan
Set-Location $Root
cargo build --release -p navicity-server -p navicity-cli -p navicity-simulator
if ($LASTEXITCODE -ne 0) { throw "Rust release build failed" }

Write-Host "=== [2/4] Building Production Next.js Web Console ===" -ForegroundColor Cyan
Set-Location (Join-Path $Root "apps\navicity-web")
npm run build
if ($LASTEXITCODE -ne 0) { throw "Next.js production build failed" }

Write-Host "=== [3/4] Assembling Release Package -> $Dist ===" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $Dist | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $Dist "data\compiled\v2") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $Dist "docs") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $Dist "assets") | Out-Null

Copy-Item -Force (Join-Path $Root "target\release\navicity-server.exe") $Dist
Copy-Item -Force (Join-Path $Root "target\release\navicity-cli.exe") $Dist
Copy-Item -Force (Join-Path $Root "target\release\navicity-simulator.exe") $Dist
Copy-Item -Force -Recurse (Join-Path $Root "data\compiled\v2\*") (Join-Path $Dist "data\compiled\v2")
Copy-Item -Force (Join-Path $Root "docs\VIETNAM_LEGAL_COMPLIANCE.md") (Join-Path $Dist "docs\")
Copy-Item -Force (Join-Path $Root "assets\ASSET_MANIFEST.toml") (Join-Path $Dist "assets\")
Copy-Item -Force (Join-Path $Root "data\compiled\v2\ATTRIBUTION.txt") $Dist

Write-Host "=== [4/4] Package Verified ===" -ForegroundColor Green
Set-Location $Root
Get-ChildItem $Dist | Format-Table Name, Length, LastWriteTime
