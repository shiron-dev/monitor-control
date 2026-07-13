param()

$ErrorActionPreference = "Stop"

$runner = Join-Path $PSScriptRoot "run-tauri-dev.cmd"

if (-not (Test-Path $runner)) {
    throw "run-tauri-dev.cmd was not found."
}

& $runner
