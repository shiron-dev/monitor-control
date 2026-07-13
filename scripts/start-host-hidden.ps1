param(
    [string]$Configuration = "Debug",
    [int]$Port = 45683
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$project = Join-Path $root "services\monitor-host-windows\src\MonitorControl.Host.Windows\MonitorControl.Host.Windows.csproj"
$hostDir = Join-Path $root "services\monitor-host-windows\src\MonitorControl.Host.Windows\bin\$Configuration\net8.0"
$hostExe = Join-Path $hostDir "MonitorControl.Host.Windows.exe"

if (Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    exit 0
}

if (-not (Test-Path $hostExe)) {
    if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
        throw "dotnet was not found. Install the .NET 8 SDK or later."
    }

    dotnet build $project --configuration $Configuration | Out-Null
}

Start-Process -FilePath $hostExe -WorkingDirectory $hostDir -WindowStyle Hidden
