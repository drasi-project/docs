$ErrorActionPreference = "Stop"
Write-Host "Building Drasi Server and plugins from source; see ../../README.md#getting-drasi-server."
python (Join-Path $PSScriptRoot "demo.py") build @args
exit $LASTEXITCODE
