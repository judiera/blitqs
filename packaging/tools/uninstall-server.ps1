#Requires -RunAsAdministrator
# Removes what setup-server.ps1 added: the services "BlitQS Server" and "BlitQS MariaDB" and the firewall rule.
# Site data (C:\ProgramData\BlitQS: configuration, database, uploads, logs) is kept unless -RemoveData is given.
# Run by the uninstaller.

param(
    [string]$DataDir = (Join-Path $env:ProgramData 'BlitQS'),
    [switch]$RemoveData
)

foreach ($name in 'BlitQSServer', 'BlitQSMariaDB') {
    $service = Get-Service $name -ErrorAction SilentlyContinue
    if ($service) {
        if ($service.Status -ne 'Stopped') { Stop-Service $name -Force -ErrorAction SilentlyContinue }
        sc.exe delete $name | Out-Null
        Write-Host "Service $name removed."
    }
}
netsh advfirewall firewall delete rule name='BlitQS Server' | Out-Null

if ($RemoveData -and (Test-Path $DataDir)) {
    Remove-Item $DataDir -Recurse -Force
    Write-Host "Data folder removed: $DataDir"
} elseif (Test-Path $DataDir) {
    Write-Host "Data kept in $DataDir"
}
