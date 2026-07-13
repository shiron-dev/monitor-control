param()

$ErrorActionPreference = "Stop"

function Assert-Admin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw "Run this script from an elevated PowerShell window (Run as Administrator)."
    }
}

function Write-Step {
    param([string]$Message)
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

Assert-Admin

Write-Step "Install Visual Studio 2022 Build Tools with the C++ workload"
choco install visualstudio2022buildtools -y --package-parameters "--add Microsoft.VisualStudio.Workload.VCTools --includeRecommended --passive"

Write-Step "Install rustup"
choco install rustup.install -y

Write-Step "Remove Chocolatey GNU Rust if present"
choco uninstall rust -y

$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
$rustupExe = Join-Path $cargoBin "rustup.exe"
$cargoExe = Join-Path $cargoBin "cargo.exe"

if (-not (Test-Path $rustupExe)) {
    throw "rustup.exe was not found at $rustupExe"
}

Write-Step "Install and select the MSVC Rust toolchain"
& $rustupExe toolchain install stable-msvc
& $rustupExe default stable-msvc
& $rustupExe target add x86_64-pc-windows-msvc

Write-Step "Verify cargo host"
& $cargoExe -vV

Write-Step "Done"
Write-Host "Open a new PowerShell window after this finishes." -ForegroundColor Green
Write-Host "Then run:" -ForegroundColor Green
Write-Host "  cd <repo>\apps\desktop-ui" -ForegroundColor Yellow
Write-Host "  npm run tauri dev" -ForegroundColor Yellow
