# BlitQS - Start All Services
# Usage: .\start-all.ps1

Write-Host "`n========================================================" -ForegroundColor Cyan
Write-Host "         BlitQS - All Services Startup" -ForegroundColor Cyan
Write-Host "========================================================`n" -ForegroundColor Cyan

# LAN IP of this machine: the IPv4 address on the adapter that has a default gateway
# (avoids WSL/Hyper-V virtual adapters). Falls back to localhost.
$hostIp = (Get-NetIPConfiguration -ErrorAction SilentlyContinue |
    Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } |
    ForEach-Object { $_.IPv4Address.IPAddress } |
    Select-Object -First 1)
if (-not $hostIp) { $hostIp = "localhost" }
Write-Host "Detected host IP: $hostIp`n" -ForegroundColor Cyan

Write-Host "Cleaning ports 3000, 3001, 3003, 3004, 3100, 3101..." -ForegroundColor Yellow

$portsToKill = @(3000, 3001, 3003, 3004, 3100, 3101)
foreach ($p in $portsToKill) {
    $conns = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
    if ($conns) {
        foreach ($conn in $conns) {
            Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
        }
        Write-Host "  [x] Killed processes on port $p" -ForegroundColor Green
    }
}

# Wait (up to 15s) until every port is actually released, otherwise the new
# processes fail with EACCES / "Something is already running on port ..."
$deadline = (Get-Date).AddSeconds(15)
do {
    $busy = $portsToKill | Where-Object { Get-NetTCPConnection -LocalPort $_ -State Listen -ErrorAction SilentlyContinue }
    if (-not $busy) { break }
    Start-Sleep -Milliseconds 500
} while ((Get-Date) -lt $deadline)
if ($busy) { Write-Host "  [!] Ports still in use: $($busy -join ', ')" -ForegroundColor Red }

Write-Host "`nPORT MAP:" -ForegroundColor Green
Write-Host "  Backend API:              http://$hostIp`:3000" -ForegroundColor White
Write-Host "  Admin interface:          http://$hostIp`:3001" -ForegroundColor White
Write-Host "  Touchscreen (kiosk):      http://$hostIp`:3003" -ForegroundColor White
Write-Host "  Print Service:            http://$hostIp`:3101" -ForegroundColor White
Write-Host "  Display Screen:           http://$hostIp`:3004" -ForegroundColor White
Write-Host "  Voice Service (SAPI):     http://$hostIp`:3100`n" -ForegroundColor White

Write-Host "Launching services...`n" -ForegroundColor Cyan

$baseDir = "C:\Users\User\Documents\react\QMS_V2"
$logDir = "$baseDir\logs"
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }

$timestamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$baseDir\ticketing-system'; npm start 2>&1 | Tee-Object -FilePath '$logDir\backend-admin_$timestamp.log'" -WindowStyle Minimized
Write-Host "  [OK] Backend started on port 3000 -> logs\backend-admin_$timestamp.log" -ForegroundColor Green

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$baseDir\admin-interface'; `$env:BROWSER='none'; npm start 2>&1 | Tee-Object -FilePath '$logDir\admin_$timestamp.log'" -WindowStyle Minimized
Write-Host "  [OK] Admin interface started on port 3001 -> logs\admin_$timestamp.log" -ForegroundColor Green

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$baseDir\blitqs_touchscreen'; npm start 2>&1 | Tee-Object -FilePath '$logDir\touchscreen_$timestamp.log'" -WindowStyle Minimized
Write-Host "  [OK] Touchscreen started on port 3003 -> logs\touchscreen_$timestamp.log" -ForegroundColor Green

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$baseDir\ticket_printer_service'; dotnet run 2>&1 | Tee-Object -FilePath '$logDir\printservice_$timestamp.log'" -WindowStyle Minimized
Write-Host "  [OK] Print Service started on port 3101 -> logs\printservice_$timestamp.log" -ForegroundColor Green

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$baseDir\blitqs_screen_v2'; npm start 2>&1 | Tee-Object -FilePath '$logDir\screen_$timestamp.log'" -WindowStyle Minimized
Write-Host "  [OK] Display Screen started on port 3004 -> logs\screen_$timestamp.log" -ForegroundColor Green

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$baseDir\voice-service'; `$env:TTS_ENGINE='sapi'; npm start 2>&1 | Tee-Object -FilePath '$logDir\voice_$timestamp.log'" -WindowStyle Minimized
Write-Host "  [OK] Voice Service started on port 3100 -> logs\voice_$timestamp.log" -ForegroundColor Green

function Test-ServiceHealth {
    param(
        [string]$Name,
        [string]$Url,
        [int]$MaxAttempts = 20,
        [int]$RetryDelaySec = 2
    )

    $lastError = ""
    for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
        try {
            $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
            if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 400) {
                return [PSCustomObject]@{
                    Name = $Name
                    Url = $Url
                    Passed = $true
                    StatusCode = $response.StatusCode
                    Attempts = $attempt
                    Error = ""
                }
            }
            $lastError = "HTTP $($response.StatusCode)"
        }
        catch {
            $lastError = $_.Exception.Message
        }

        if ($attempt -lt $MaxAttempts) {
            Start-Sleep -Seconds $RetryDelaySec
        }
    }

    return [PSCustomObject]@{
        Name = $Name
        Url = $Url
        Passed = $false
        StatusCode = $null
        Attempts = $MaxAttempts
        Error = $lastError
    }
}

Write-Host "`nRunning post-launch health checks..." -ForegroundColor Cyan

$healthChecks = @(
    @{ Name = "Backend"; Url = "http://$hostIp`:3000/display/health" },
    @{ Name = "Admin interface"; Url = "http://$hostIp`:3001" },
    @{ Name = "Touchscreen"; Url = "http://$hostIp`:3003" },
    @{ Name = "Print Service"; Url = "http://$hostIp`:3101/health" },
    @{ Name = "Display Screen"; Url = "http://$hostIp`:3004" },
    @{ Name = "Voice Service"; Url = "http://$hostIp`:3100/health" }
)

$healthResults = @()
foreach ($check in $healthChecks) {
    $result = Test-ServiceHealth -Name $check.Name -Url $check.Url
    $healthResults += $result

    if ($result.Passed) {
        Write-Host ("  [PASS] {0} -> {1} (HTTP {2}, attempt {3})" -f $result.Name, $result.Url, $result.StatusCode, $result.Attempts) -ForegroundColor Green
    }
    else {
        Write-Host ("  [FAIL] {0} -> {1} ({2})" -f $result.Name, $result.Url, $result.Error) -ForegroundColor Red
    }
}

$failedHealthChecks = @($healthResults | Where-Object { -not $_.Passed })
$passedCount = $healthResults.Count - $failedHealthChecks.Count

Write-Host "" 
Write-Host ("Health check summary: {0}/{1} passed" -f $passedCount, $healthResults.Count) -ForegroundColor Cyan
if ($failedHealthChecks.Count -gt 0) {
    Write-Host "Some services failed health checks. Review logs in /logs for details." -ForegroundColor Yellow
}

Write-Host "`nAll 6 services launched in minimized windows" -ForegroundColor Green
Write-Host "Admin UI: http://$hostIp`:3001   Kiosk: http://$hostIp`:3003   Screen: http://$hostIp`:3004" -ForegroundColor Cyan
Write-Host "To stop: Close the PowerShell windows or press Ctrl+C in each`n" -ForegroundColor Yellow
