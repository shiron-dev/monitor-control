param(
    [switch]$SkipDesktopDependencies,
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

function Write-Step {
    param([string]$Message)
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Assert-Command {
    param(
        [string]$Name,
        [string]$InstallHint
    )

    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "$Name was not found. $InstallHint"
    }
}

$root = Split-Path -Parent $PSScriptRoot
$nugetConfig = Join-Path $root "NuGet.Config"
$solution = Join-Path $root "MonitorControl.sln"

Write-Step "Check .NET SDK"
Assert-Command -Name "dotnet" -InstallHint "Install the .NET 8 SDK or later."
dotnet --version

Write-Step "Restore solution"
dotnet restore $solution --configfile $nugetConfig

if (-not $SkipBuild) {
    Write-Step "Build solution"
    dotnet build $solution --configfile $nugetConfig
}

if (-not $SkipDesktopDependencies) {
    Write-Step "Check desktop dependencies"
    Assert-Command -Name "node" -InstallHint "Install Node.js 20 or later."
    Assert-Command -Name "npm" -InstallHint "Make sure npm is available."
    Assert-Command -Name "cargo" -InstallHint "Install Rust before building the Tauri desktop app."

    if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
        Write-Warning "cargo was not found. Install Rust if you want to build the Tauri desktop app."
    }

    $cargoVersion = cargo -vV
    $cargoHostLine = $cargoVersion | Where-Object { $_ -like "host:*" }

    if ($cargoHostLine -like "*windows-gnu*") {
        Write-Warning "A GNU Rust toolchain was detected. Tauri on Windows should use x86_64-pc-windows-msvc."
        Write-Warning "Install Visual Studio Build Tools (Desktop development with C++) and the MSVC Rust toolchain."
    }

    Write-Step "Install npm workspace dependencies"
    Push-Location $root
    try {
        npm install
    }
    finally {
        Pop-Location
    }
}

Write-Step "Setup complete"
Write-Host "You can start the Windows host with:" -ForegroundColor Green
Write-Host "  powershell -ExecutionPolicy Bypass -File .\scripts\run-host.ps1" -ForegroundColor Yellow
Write-Host ""
Write-Host "To start the Tauri UI:" -ForegroundColor Green
Write-Host "  cd apps\desktop-ui" -ForegroundColor Yellow
Write-Host "  npm run tauri dev" -ForegroundColor Yellow
