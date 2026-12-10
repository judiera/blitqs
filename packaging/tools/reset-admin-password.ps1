#Requires -RunAsAdministrator
# Resets the password of the "admin" account (installed copy). Run it as administrator: the
# configuration in the data folder is readable by administrators only.

param([string]$DataDir = (Join-Path $env:ProgramData 'BlitQS'))

$root = Split-Path $PSScriptRoot -Parent
$env:BLITQS_DATA_DIR = $DataDir
$env:NODE_ENV = 'production'
Push-Location (Join-Path $root 'server')
try {
    & (Join-Path $root 'node\node.exe') resetAdminPassword.js
} finally {
    Pop-Location
}
