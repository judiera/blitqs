#Requires -RunAsAdministrator
# Stops and removes the Windows service "BlitQS Server". Site data (C:\ProgramData\BlitQS) is kept
# unless -RemoveData is given.

param(
    [string]$DataDir = (Join-Path $env:ProgramData 'BlitQS'),
    [switch]$RemoveData
)

$name = 'BlitQSServer'
$service = Get-Service $name -ErrorAction SilentlyContinue
if ($service) {
    if ($service.Status -ne 'Stopped') { Stop-Service $name -Force }
    sc.exe delete $name | Out-Null
    Write-Host 'Service BlitQS Server removed.'
} else {
    Write-Host 'Service BlitQS Server is not installed.'
}

if ($RemoveData -and (Test-Path $DataDir)) {
    Remove-Item $DataDir -Recurse -Force
    Write-Host "Data folder removed: $DataDir"
} elseif (Test-Path $DataDir) {
    Write-Host "Data kept in $DataDir"
}
