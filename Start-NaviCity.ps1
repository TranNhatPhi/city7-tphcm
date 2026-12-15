<#
.SYNOPSIS
    1-Click Launcher for NaviCity TP.HCM (8-District V2 Open World & Digital Twin).
    Starts the optimized Rust simulation server (port 3030) and Next.js 3D Web Client (port 3000).
#>
$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot

$ServerExe = Join-Path $Root "target\release\navicity-server.exe"
if (-not (Test-Path $ServerExe)) {
    $ServerExe = Join-Path $Root "target\debug\navicity-server.exe"
}

Write-Host "Starting NaviCity Rust Simulation Server ($ServerExe)..." -ForegroundColor Cyan
$server = Start-Process -FilePath $ServerExe -WorkingDirectory $Root -PassThru

Write-Host "Starting NaviCity Next.js + Three.js 3D Client (http://localhost:3000)..." -ForegroundColor Green
Set-Location (Join-Path $Root "apps\navicity-web")
try {
    npm run start
} finally {
    if ($server -and -not $server.HasExited) {
        Stop-Process -Id $server.Id -Force
    }
}
