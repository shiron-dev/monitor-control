param(
    [string]$Configuration = "Debug",
    [string]$Name = "MonitorControlHost",
    [switch]$Unregister
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$project = Join-Path $root "services\monitor-host-windows\src\MonitorControl.Host.Windows\MonitorControl.Host.Windows.csproj"
$starter = Join-Path $PSScriptRoot "start-host-hidden.ps1"
$runKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"

if ($Unregister) {
    Remove-ItemProperty -Path $runKey -Name $Name -ErrorAction SilentlyContinue
    Write-Host "Removed startup entry '$Name'."
    exit 0
}

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw "dotnet was not found. Install the .NET 8 SDK or later."
}

if (-not (Test-Path $starter)) {
    throw "Startup helper was not found: $starter"
}

dotnet build $project --configuration $Configuration

& $starter -Configuration $Configuration

$command = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$starter`" -Configuration `"$Configuration`""
New-Item -Path $runKey -Force | Out-Null
Set-ItemProperty -Path $runKey -Name $Name -Value $command

Write-Host "Started Monitor Control host and registered startup entry '$Name'."
Write-Host $command
