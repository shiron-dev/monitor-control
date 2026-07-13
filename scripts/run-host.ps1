param(
    [string]$Configuration = "Debug",
    [switch]$Restart
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$project = Join-Path $root "services\monitor-host-windows\src\MonitorControl.Host.Windows\MonitorControl.Host.Windows.csproj"
$nugetConfig = Join-Path $root "NuGet.Config"

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw "dotnet was not found. Install the .NET 8 SDK or later."
}

$connection = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 45683 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1

if ($connection) {
    $process = Get-Process -Id $connection.OwningProcess -ErrorAction SilentlyContinue
    $processName = if ($process) { $process.ProcessName } else { "PID $($connection.OwningProcess)" }

    if (-not $Restart) {
        throw "Monitor host port 45683 is already in use by $processName. Stop that process, or run scripts\run-host.ps1 -Restart."
    }

    Stop-Process -Id $connection.OwningProcess -Force
    Start-Sleep -Seconds 1
}

dotnet run --project $project --configuration $Configuration --configfile $nugetConfig
