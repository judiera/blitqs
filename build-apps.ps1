# Builds the admin, kiosk and screen apps for production mode.
# The backend serves the builds when SERVE_APPS=1 (BlitQS Tray: Mode > Production).
#
#   .\build-apps.ps1                 build the three apps
#   .\build-apps.ps1 admin screen    build only some of them (admin, kiosk, screen)

param([string[]]$Apps = @('admin', 'kiosk', 'screen'))

# npm writes progress to stderr: judge each step by its exit code, not by stderr output
$ErrorActionPreference = 'Continue'
$root = $PSScriptRoot
$all = [ordered]@{
    admin  = @{ Dir = 'admin-interface';    Out = 'build' }
    kiosk  = @{ Dir = 'blitqs_touchscreen'; Out = 'build' }
    screen = @{ Dir = 'blitqs_screen_v2';   Out = 'dist' }
}

foreach ($name in $Apps) {
    if (-not $all.Contains($name)) {
        Write-Host "Unknown app '$name'. Use: $($all.Keys -join ', ')" -ForegroundColor Red
        exit 1
    }
}

# CRA turns warnings into errors when CI is set; no source maps in the delivered builds.
$env:CI = $null
$env:GENERATE_SOURCEMAP = 'false'

$failed = @()
foreach ($name in $Apps) {
    $app = $all[$name]
    $dir = Join-Path $root $app.Dir
    Write-Host "`n=== $name ($($app.Dir)) ===" -ForegroundColor Cyan
    Push-Location $dir
    try {
        if (-not (Test-Path 'node_modules')) {
            Write-Host 'Installing packages...'
            npm install --no-audit --no-fund
            if ($LASTEXITCODE -ne 0) { throw 'npm install failed' }
        }
        $started = Get-Date
        npm run build
        if ($LASTEXITCODE -ne 0) { throw 'build failed' }
        if (-not (Test-Path (Join-Path $app.Out 'index.html'))) { throw "no $($app.Out)\index.html after the build" }
        $secs = [int]((Get-Date) - $started).TotalSeconds
        Write-Host "OK: $dir\$($app.Out) ($secs s)" -ForegroundColor Green
    }
    catch {
        Write-Host "FAILED: $name - $_" -ForegroundColor Red
        $failed += $name
    }
    finally {
        Pop-Location
    }
}

if ($failed.Count) {
    Write-Host "`nFailed: $($failed -join ', ')" -ForegroundColor Red
    exit 1
}
Write-Host "`nAll builds done. Start the backend with SERVE_APPS=1 (BlitQS Tray: Mode > Production)." -ForegroundColor Green
