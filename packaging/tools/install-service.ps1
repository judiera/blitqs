#Requires -RunAsAdministrator
# Installs (or updates) the Windows service "BlitQS Server" from this BlitQS folder and starts it.
# Site data and configuration go to the data folder (default C:\ProgramData\BlitQS); they are kept on update.
#
#   tools\install-service.ps1
#   tools\install-service.ps1 -ImportFrom C:\QMS_V2\ticketing-system   take .env, media, gallery and logos from an older copy
#   tools\install-service.ps1 -DataDir D:\BlitQSData

param(
    [string]$DataDir = (Join-Path $env:ProgramData 'BlitQS'),
    [string]$ImportFrom
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$name = 'BlitQSServer'
$account = "NT SERVICE\$name"
$exe = Join-Path $root 'service\BlitQSService.exe'
foreach ($f in $exe, (Join-Path $root 'node\node.exe'), (Join-Path $root 'server\blitqs2_server.js')) {
    if (-not (Test-Path $f)) { throw "Not a complete BlitQS folder: $f is missing" }
}

# ---------- Data folder ----------
Write-Host "Data folder: $DataDir"
$config = Join-Path $DataDir 'config'
foreach ($d in 'config', 'logs', 'media', 'gallery', 'branding') { New-Item -ItemType Directory -Force (Join-Path $DataDir $d) | Out-Null }

if ($ImportFrom) {
    if (-not (Test-Path $ImportFrom)) { throw "ImportFrom folder not found: $ImportFrom" }
    foreach ($d in 'media', 'gallery', 'branding') {
        $src = Join-Path $ImportFrom $d
        if (Test-Path $src) {
            # Existing files in the data folder win
            Get-ChildItem $src -File | Where-Object { -not (Test-Path (Join-Path $DataDir "$d\$($_.Name)")) } |
                Copy-Item -Destination (Join-Path $DataDir $d)
            Write-Host "  imported $d from $src"
        }
    }
}

$envFile = Join-Path $config 'server.env'
if (-not (Test-Path $envFile)) {
    $oldEnv = if ($ImportFrom) { Join-Path $ImportFrom '.env' } else { $null }
    if ($oldEnv -and (Test-Path $oldEnv)) {
        Copy-Item $oldEnv $envFile
        Write-Host "  configuration copied from $oldEnv"
    } else {
        $bytes = New-Object byte[] 48
        [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
        $secret = -join ($bytes | ForEach-Object { $_.ToString('x2') })
        (Get-Content (Join-Path $root 'server\.env.example')) -replace '^JWT_SECRET=.*$', "JWT_SECRET=$secret" |
            Set-Content $envFile -Encoding ASCII
        Write-Host "  new configuration with a generated JWT secret: $envFile" -ForegroundColor Yellow
        Write-Host "  Check the database settings (DB_*) in it." -ForegroundColor Yellow
    }
}

# ---------- Service ----------
$existing = Get-Service $name -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host 'Updating the existing service...'
    # A service still starting or stopping (e.g. started by BlitQS Tray a moment ago) refuses Stop: wait for it
    if ($existing.Status -eq 'StartPending') { try { $existing.WaitForStatus('Running', [TimeSpan]::FromSeconds(60)) } catch { } }
    if ($existing.Status -eq 'StopPending') { try { $existing.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60)) } catch { } }
    $existing.Refresh()
    if ($existing.Status -ne 'Stopped') {
        Stop-Service $name -Force -ErrorAction SilentlyContinue
        try { $existing.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60)) } catch { throw "the service $name did not stop: $_" }
    }
    sc.exe config $name binPath= "`"$exe`"" start= delayed-auto | Out-Null
} else {
    Write-Host 'Creating the service...'
    New-Service -Name $name -DisplayName 'BlitQS Server' -BinaryPathName "`"$exe`"" -StartupType Automatic `
        -Description 'Queue management system: API, admin, kiosk and display screen apps (ports 3000, 3001, 3003, 3004).' | Out-Null
    sc.exe config $name start= delayed-auto | Out-Null
}
# Own low-privilege account (no password), restart on failure, and let signed-in users start/stop it from BlitQS Tray
sc.exe config $name obj= $account | Out-Null
sc.exe failure $name reset= 86400 actions= restart/5000/restart/10000/restart/30000 | Out-Null
$sddl = (sc.exe sdshow $name | Where-Object { $_ -match 'D:' }).Trim()
$ace = '(A;;RPWPLCRC;;;IU)'
if ($sddl -notlike "*$ace*") {
    $sddl = if ($sddl -match 'S:') { $sddl -replace 'S:', "${ace}S:" } else { "$sddl$ace" }
    sc.exe sdset $name $sddl | Out-Null
}

# ---------- Rights ----------
# Program folder: read. Data folder: modify. Configuration (secrets): service and administrators only.
# Rights are set on the folders and inherited by their files (no /T: inheritance flags are invalid on files).
function Grant-BlitQSRights([string[]]$arguments) {
    $out = & icacls @arguments 2>&1
    if ($LASTEXITCODE -ne 0) { throw "icacls $($arguments -join ' ') failed: $out" }
}
Grant-BlitQSRights @($root, '/grant', "${account}:(OI)(CI)RX", '/Q')
Grant-BlitQSRights @($DataDir, '/grant', "${account}:(OI)(CI)M", '/Q')
Grant-BlitQSRights @($config, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', "${account}:(OI)(CI)RX", '/Q')
Get-ChildItem $config -File | ForEach-Object { Grant-BlitQSRights @($_.FullName, '/reset', '/Q') }  # files follow the folder
# Demo mode flag: the server switches modes by rewriting this file, the only one in config it may change
$demoFlag = Join-Path $config 'demo-mode.json'
if (-not (Test-Path $demoFlag)) { Set-Content $demoFlag '{ "enabled": false }' -Encoding ASCII }
Grant-BlitQSRights @($demoFlag, '/grant', "${account}:M", '/Q')

# ---------- Start ----------
Write-Host 'Starting...'
Start-Service $name
$deadline = (Get-Date).AddSeconds(90)
$up = $false
while ((Get-Date) -lt $deadline -and -not $up) {
    Start-Sleep -Seconds 2
    # .NET call rather than Invoke-WebRequest: a transcript records each failed cmdlet call as an error
    try {
        $req = [Net.WebRequest]::Create('http://127.0.0.1:3000/display/health'); $req.Timeout = 3000
        $resp = $req.GetResponse(); $up = [int]$resp.StatusCode -eq 200; $resp.Close()
    } catch { }
}
$log = Join-Path $DataDir "logs\server_$(Get-Date -Format 'yyyy-MM-dd').log"
if ($up) {
    Write-Host "BlitQS Server is running: http://localhost:3001 (admin). Log: $log" -ForegroundColor Green
} else {
    Write-Host "BlitQS Server did not answer within 90 s. Last lines of $log :" -ForegroundColor Red
    if (Test-Path $log) { Get-Content $log -Tail 20 }
    exit 1
}
