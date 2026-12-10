#Requires -RunAsAdministrator
# Sets up (or updates) the BlitQS server on this PC. Run by the installer; can also be run by hand.
#   1. Database, only when there is no configuration yet (an update keeps everything):
#        -Database embedded  MariaDB from this folder as the Windows service "BlitQS MariaDB" (local access only)
#        -Database external  an existing MySQL / MariaDB server (-DbHost, -DbPort, -DbName, -DbUser, -DbPassword)
#   2. Configuration <data>\config\server.env with a generated JWT secret
#   3. Windows service "BlitQS Server" (install-service.ps1) and its start
#   4. Firewall rule for ports 3000, 3001, 3003 and 3004, from the local network only
# A log is written to <data>\logs\setup_<date>.log.

param(
    [ValidateSet('embedded', 'external')]
    [string]$Database = 'embedded',
    [string]$DbHost = '127.0.0.1',
    [int]$DbPort = 3306,
    [string]$DbName = 'qmsv2',
    [string]$DbUser = 'root',
    [string]$DbPassword = '',
    [string]$DbPasswordFile,   # file holding the password (read, then deleted): keeps it off the command line
    [string]$DataDir = (Join-Path $env:ProgramData 'BlitQS')
)

$ErrorActionPreference = 'Stop'
if ($DbPasswordFile -and (Test-Path $DbPasswordFile)) {
    $DbPassword = (Get-Content $DbPasswordFile -Raw).TrimEnd("`r", "`n")
    Remove-Item $DbPasswordFile -Force
}
$root = Split-Path $PSScriptRoot -Parent
$config = Join-Path $DataDir 'config'
$envFile = Join-Path $config 'server.env'
$mdbBin = Join-Path $root 'mariadb\bin'
$mdbService = 'BlitQSMariaDB'

# ---------- 0. Copy installed under the old name QMS ----------
# Its services are removed and its data folder (configuration, embedded database, uploads, logs) becomes the
# BlitQS one, before anything is created there. The embedded database service is registered again below.
$oldData = Join-Path $env:ProgramData 'QMS'
$oldRoot = Join-Path $env:ProgramFiles 'QMS'
$oldMariaDb = $null
$renamed = $false
if ($DataDir -eq (Join-Path $env:ProgramData 'BlitQS') -and -not (Test-Path $envFile) -and
    (Test-Path (Join-Path $oldData 'config\server.env'))) {
    $old = Get-CimInstance Win32_Service -Filter "Name='QMSMariaDB'"
    if ($old) { $oldMariaDb = @{ Path = $old.PathName; Account = $old.StartName } }
    foreach ($s in 'QMSServer', 'QMSMariaDB') {
        if (Get-Service $s -ErrorAction SilentlyContinue) {
            Stop-Service $s -Force -ErrorAction SilentlyContinue
            & sc.exe delete $s | Out-Null
        }
    }
    Start-Sleep 2   # let the stopped processes release their files
    if (Test-Path $DataDir) {
        & robocopy.exe $oldData $DataDir /E /MOVE /NFL /NDL /NJH /NJS /NP | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "Could not move $oldData to $DataDir (robocopy code $LASTEXITCODE)" }
    } else {
        Move-Item $oldData $DataDir
    }
    $renamed = $true
}

foreach ($d in 'config', 'logs') { New-Item -ItemType Directory -Force (Join-Path $DataDir $d) | Out-Null }
Start-Transcript -Path (Join-Path $DataDir "logs\setup_$(Get-Date -Format 'yyyy-MM-dd_HHmmss').log") | Out-Null
if ($renamed) { Write-Host "Renamed from QMS: data moved from $oldData to $DataDir, old services removed." }

function New-Secret([int]$bytes) {
    $b = New-Object byte[] $bytes
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    -join ($b | ForEach-Object { $_.ToString('x2') })
}

# Runs a program and returns its output (stdout and stderr) as text. Throws when its exit code isn't 0.
# Windows PowerShell 5.1 turns any stderr line into an error, which 'Stop' would make fatal even on success.
function Invoke-Exe([string]$exe, [string[]]$arguments, [string]$what) {
    $ErrorActionPreference = 'Continue'
    $out = (& $exe @arguments 2>&1 | ForEach-Object { "$_" }) -join "`n"
    if ($LASTEXITCODE -ne 0) { throw "$what failed (code $LASTEXITCODE): $out" }
    $out
}

# MariaDB client with the credentials in a temporary file (never on the command line)
function Invoke-Sql([string]$sql, [string]$h, [int]$port, [string]$user, [string]$password, [switch]$Quiet) {
    $cnf = [IO.Path]::GetTempFileName()
    try {
        Set-Content $cnf "[client]`nuser=$user`npassword=$password`nhost=$h`nport=$port`n" -Encoding ASCII
        $out = Invoke-Exe (Join-Path $mdbBin 'mariadb.exe') @("--defaults-extra-file=$cnf", '--connect-timeout=10', '-N', '-e', $sql) "SQL ($h`:$port as $user)"
        if (-not $Quiet) { $out }
    } finally {
        Remove-Item $cnf -Force -ErrorAction SilentlyContinue
    }
}

# Name, start mode and restarts of the embedded database service; its files readable by SYSTEM,
# administrators and the service account only.
function Set-MariaDbService {
    Invoke-Exe sc.exe @('config', $mdbService, 'DisplayName=', 'BlitQS MariaDB', 'start=', 'auto') 'sc config' | Out-Null
    Invoke-Exe sc.exe @('description', $mdbService, 'Embedded database of the queue management system (BlitQS Server), local access only.') 'sc description' | Out-Null
    Invoke-Exe sc.exe @('failure', $mdbService, 'reset=', '86400', 'actions=', 'restart/5000/restart/10000/restart/30000') 'sc failure' | Out-Null
    $account = (Get-CimInstance Win32_Service -Filter "Name='$mdbService'").StartName
    $grants = @('*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F')
    if ($account -and $account -ne 'LocalSystem') { $grants += "${account}:(OI)(CI)F" }
    Invoke-Exe icacls.exe (@((Join-Path $DataDir 'mariadb'), '/inheritance:r', '/grant:r') + $grants + @('/T', '/C', '/Q')) 'icacls on the database folder' | Out-Null
}

function Get-FreePort([int]$from) {
    $used = (Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue).LocalPort
    for ($p = $from; $p -lt $from + 100; $p++) { if ($used -notcontains $p) { return $p } }
    throw "No free port from $from"
}

# Embedded database: lets the BlitQS user create and use <DB_NAME>_demo, the database of demo mode
# (start page → Demo). Uses the root access kept in configmariadb-root.cnf.
function Grant-DemoDatabase {
    $rootCnf = Join-Path $config 'mariadb-root.cnf'
    if (-not (Test-Path $rootCnf) -or -not (Test-Path $envFile)) { return }
    $envLines = Get-Content $envFile
    $name = (($envLines | Where-Object { $_ -match '^DB_NAME=' }) -replace '^DB_NAME=', '').Trim()
    $user = (($envLines | Where-Object { $_ -match '^DB_USER=' }) -replace '^DB_USER=', '').Trim()
    if (-not $name -or -not $user -or $user -eq 'root') { return }
    $sql = "GRANT ALL ON ``$($name)_demo``.* TO '$user'@'localhost'; GRANT ALL ON ``$($name)_demo``.* TO '$user'@'127.0.0.1'; FLUSH PRIVILEGES;"
    try {
        Invoke-Exe (Join-Path $mdbBin 'mariadb.exe') @("--defaults-extra-file=$rootCnf", '--connect-timeout=10', '-e', $sql) 'grant on the demo database' | Out-Null
        Write-Host "Demo mode: $user may use the database $($name)_demo."
    } catch {
        Write-Warning "Demo mode will not be available: $_"
    }
}

function Set-EnvValue([string[]]$lines, [string]$key, [string]$value) {
    $found = $false
    $lines = $lines | ForEach-Object { if ($_ -match "^\s*#?\s*$key=") { $found = $true; "$key=$value" } else { $_ } }
    if (-not $found) { $lines += "$key=$value" }
    return , $lines
}

try {
    Write-Host "BlitQS server setup. Program: $root  Data: $DataDir"

    # ---------- 1. Database ----------
    if ($oldMariaDb -and -not (Get-Service $mdbService -ErrorAction SilentlyContinue)) {
        # Same command line and account as the old QMSMariaDB service, with the new folders and name
        $mdbIni = Join-Path $DataDir 'mariadb\data\my.ini'
        (Get-Content $mdbIni) -replace '(?i)ProgramData([\\/])QMS([\\/])', 'ProgramData$1BlitQS$2' | Set-Content $mdbIni -Encoding ASCII
        $path = $oldMariaDb.Path -replace [regex]::Escape($oldRoot), $root.Replace('$', '$$') `
                                 -replace [regex]::Escape($oldData), $DataDir.Replace('$', '$$') `
                                 -replace 'QMSMariaDB', $mdbService
        Write-Host "Registering the embedded database as $mdbService`: $path"
        New-Service -Name $mdbService -BinaryPathName $path -StartupType Automatic | Out-Null
        $account = $oldMariaDb.Account -replace 'QMSMariaDB', $mdbService
        if ($account -and $account -ne 'LocalSystem') {
            Invoke-Exe sc.exe @('config', $mdbService, 'obj=', $account) 'sc config obj' | Out-Null
        }
        Set-MariaDbService
    }

    if (Test-Path $envFile) {
        Write-Host "Existing configuration kept: $envFile"
        if (Get-Service $mdbService -ErrorAction SilentlyContinue) {
            if ((Get-Service $mdbService).Status -ne 'Running') { Start-Service $mdbService }
            Write-Host 'Embedded database (BlitQS MariaDB) running.'
            Grant-DemoDatabase
        }
    } else {
        if ($Database -eq 'embedded') {
            $mdbData = Join-Path $DataDir 'mariadb\data'
            if (Get-Service $mdbService -ErrorAction SilentlyContinue) {
                throw "The service $mdbService exists but $envFile is missing. Restore that file, or remove the service (sc.exe delete $mdbService) and $mdbData."
            }
            if ((Test-Path $mdbData) -and (Get-ChildItem $mdbData -Force | Select-Object -First 1)) {
                throw "$mdbData already holds a database but $envFile is missing. Restore that file, or move the folder away."
            }
            $port = Get-FreePort 3307
            $rootPassword = New-Secret 24
            Write-Host "Creating the embedded database (MariaDB, port $port)..."
            New-Item -ItemType Directory -Force $mdbData | Out-Null
            try {
                Invoke-Exe (Join-Path $mdbBin 'mariadb-install-db.exe') @("--datadir=$mdbData", "--service=$mdbService",
                    "--port=$port", "--password=$rootPassword", '--silent') 'mariadb-install-db' | Out-Null
                Add-Content (Join-Path $mdbData 'my.ini') "`n[mysqld]`nbind-address=127.0.0.1`ncharacter-set-server=utf8mb4`ncollation-server=utf8mb4_unicode_ci`n" -Encoding ASCII
                Start-Service $mdbService
                Set-MariaDbService

                for ($i = 0; $i -lt 30; $i++) {
                    try { Invoke-Sql 'SELECT 1' '127.0.0.1' $port 'root' $rootPassword -Quiet; break } catch { Start-Sleep 1 }
                }
                $DbHost = '127.0.0.1'; $DbPort = $port; $DbName = 'qmsv2'; $DbUser = 'qms'; $DbPassword = New-Secret 18
                Invoke-Sql ("CREATE DATABASE IF NOT EXISTS ``$DbName`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; " +
                    "CREATE USER '$DbUser'@'localhost' IDENTIFIED BY '$DbPassword'; CREATE USER '$DbUser'@'127.0.0.1' IDENTIFIED BY '$DbPassword'; " +
                    "GRANT ALL ON ``$DbName``.* TO '$DbUser'@'localhost'; GRANT ALL ON ``$DbName``.* TO '$DbUser'@'127.0.0.1'; FLUSH PRIVILEGES;") `
                    '127.0.0.1' $port 'root' $rootPassword -Quiet
            } catch {
                # Undo the half-made database so the next attempt starts clean
                Write-Host 'Removing the incomplete embedded database...'
                if (Get-Service $mdbService -ErrorAction SilentlyContinue) {
                    Stop-Service $mdbService -Force -ErrorAction SilentlyContinue
                    & sc.exe delete $mdbService | Out-Null
                }
                Start-Sleep 2
                Remove-Item (Join-Path $DataDir 'mariadb') -Recurse -Force -ErrorAction SilentlyContinue
                throw
            }
            # Root access for maintenance, readable by administrators only (config folder)
            Set-Content (Join-Path $config 'mariadb-root.cnf') "[client]`nuser=root`npassword=$rootPassword`nhost=127.0.0.1`nport=$port`n" -Encoding ASCII
            Write-Host "Embedded database ready: $DbName on 127.0.0.1:$port (user $DbUser)."
        } else {
            Write-Host "Checking the database server $DbHost`:$DbPort..."
            Invoke-Sql "CREATE DATABASE IF NOT EXISTS ``$DbName`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;" $DbHost $DbPort $DbUser $DbPassword -Quiet
            Write-Host "Database $DbName reachable."
        }

        # ---------- 2. Configuration ----------
        $lines = Get-Content (Join-Path $root 'server\.env.example')
        $values = [ordered]@{
            JWT_SECRET = (New-Secret 48); DB_HOST = $DbHost; DB_PORT = $DbPort; DB_NAME = $DbName
            DB_USER = $DbUser; DB_PASSWORD = $DbPassword
        }
        foreach ($k in $values.Keys) { $lines = Set-EnvValue $lines $k $values[$k] }
        Set-Content $envFile $lines -Encoding ASCII
        Write-Host "Configuration written: $envFile"
        Grant-DemoDatabase
    }

    # ---------- 3. Service ----------
    & (Join-Path $PSScriptRoot 'install-service.ps1') -DataDir $DataDir
    if ($LASTEXITCODE) { throw 'BlitQS Server did not start (see above).' }
    if (Get-Service $mdbService -ErrorAction SilentlyContinue) {
        sc.exe config BlitQSServer depend= $mdbService | Out-Null  # start the database first at boot
    }

    # ---------- 4. Firewall ----------
    netsh advfirewall firewall delete rule name='BlitQS Server' | Out-Null
    netsh advfirewall firewall delete rule name='QMS Server' | Out-Null   # name before the rename to BlitQS
    $out = netsh advfirewall firewall add rule name='BlitQS Server' dir=in action=allow protocol=TCP localport=3000,3001,3003,3004 `
        remoteip=localsubnet profile=any description='BlitQS: API, admin, kiosk and display screens, from the local network' 2>&1
    if ($LASTEXITCODE -ne 0) { Write-Warning "Firewall rule not added: $out" } else { Write-Host 'Firewall: ports 3000, 3001, 3003, 3004 open to the local network.' }

    # ---------- 5. Old program folder (before the rename to BlitQS) ----------
    if ((Test-Path $oldRoot) -and $oldRoot -ne $root -and (Test-Path (Join-Path $oldRoot 'server\blitqs2_server.js'))) {
        Remove-Item $oldRoot -Recurse -Force -ErrorAction SilentlyContinue
        if (Test-Path $oldRoot) { Write-Warning "Could not delete all of $oldRoot; delete it by hand." } else { Write-Host "Old program folder removed: $oldRoot" }
    }

    Write-Host 'BlitQS server ready: http://localhost:3001' -ForegroundColor Green
    $code = 0
} catch {
    Write-Host "SETUP FAILED: $_" -ForegroundColor Red
    $code = 1
} finally {
    Stop-Transcript | Out-Null
}
exit $code
