# Builds the BlitQS distribution and its installer: everything a site needs, with nothing to install by hand.
#
#   .\packaging\package.ps1                    -> both editions: dist\BlitQS-Pro, dist\BlitQS-Community, dist\prereqs,
#                                                dist\installer\BlitQS-Pro-Setup-<version>-build<n>.exe and BlitQS-Community-Setup-...
#   .\packaging\package.ps1 -Edition Pro       only one edition (Pro or Community)
#   .\packaging\package.ps1 -SkipAppBuild      reuse the current app builds
#   .\packaging\package.ps1 -NoInstaller       do not compile the installer
#   .\packaging\package.ps1 -NodeVersion 24    Node.js major version to bundle (latest release of it)
#
# Editions (README, "Editions: Community and Pro"):
#   Pro        everything; the Pro modules (server\pro) need a licence key at run time
#   Community  dist\BlitQS-Pro without server\pro, the agent tray (agent\), the Windows and Android apps
#              (apps\screen\blitqs-*), and with the admin built without src\pro (REACT_APP_EDITION=community)
#
# Layout of dist\BlitQS-Pro:
#   node\node.exe            Node.js (portable)
#   server\                  backend with its production packages
#   apps\admin|kiosk|screen  built web apps, served by the backend
#   service\BlitQSService.exe   Windows service "BlitQS Server"
#   tray\BlitQSTray.exe         BlitQS Tray (server status)
#   agent\BlitQSAgent.exe   BlitQS Agent (agent PCs)
#   print\TicketPrinterService.exe   print service (kiosk PC)
#   mariadb\                 MariaDB server and client (embedded database)
#   tools\                   set up the server, install / uninstall the service, reset the admin password
#   manual\                  user manual (French)
#   LICENSE.txt, NOTICE.txt  GNU AGPL v3.0 (Community) and the dual-licensing notice
#   TRADEMARKS.txt           trademark policy
#   EULA-PRO.txt             Pro licence agreement (Pro edition only; also shown by the Pro installer)
#   THIRD-PARTY-NOTICES.txt  licenses of the bundled components (packaging\third-party-notices.js)
# dist\prereqs holds the .NET Desktop and ASP.NET Core runtimes; the installer adds them when missing.
# Downloads are checksum-verified and cached in dist\.cache. The version is in packaging\VERSION.

param(
    [string]$Out,
    [string]$NodeVersion = '24',
    [string]$MariaDBVersion = '12.3',
    [string]$DotnetChannel = '9.0',
    [ValidateSet('Both', 'Pro', 'Community')]
    [string]$Edition = 'Both',
    [switch]$SkipAppBuild,
    [switch]$NoInstaller
)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'  # the progress bar makes downloads very slow in PowerShell 5.1
$repo = Split-Path $PSScriptRoot -Parent
# The Pro folder is always made: the Community folder is derived from it
if (-not $Out) { $Out = Join-Path $repo 'dist\BlitQS-Pro' }
$editions = if ($Edition -eq 'Both') { @('Pro', 'Community') } else { @($Edition) }
# The Pro modules may be absent (public Community repository): then only Community can be built.
$proAvailable = Test-Path (Join-Path $repo 'ticketing-system\pro')
if (-not $proAvailable -and ($editions -contains 'Pro')) {
    Write-Host 'Note: Pro sources are not present; building the Community edition only.' -ForegroundColor Yellow
    $editions = @('Community')
}
$dist = Split-Path $Out -Parent
$cache = Join-Path $repo 'dist\.cache'
$started = Get-Date
$version = (Get-Content (Join-Path $PSScriptRoot 'VERSION') -TotalCount 1).Trim()
# Build number = commits in the git history (packaging\build-info.js), the same for every program of this package
$buildInfo = & node (Join-Path $PSScriptRoot 'build-info.js') | ConvertFrom-Json
$build = $buildInfo.build

function Step($text) { Write-Host "`n=== $text ===" -ForegroundColor Cyan }
function Fail($text) { Write-Host "FAILED: $text" -ForegroundColor Red; exit 1 }

# Downloads $url into the cache once and checks its hash; returns the file path.
function Get-Verified([string]$url, [string]$name, [string]$hash, [string]$algorithm) {
    $file = Join-Path $cache $name
    if (-not (Test-Path $file)) {
        Write-Host "Downloading $name..."
        Invoke-WebRequest $url -OutFile "$file.part" -UseBasicParsing
        Move-Item "$file.part" $file -Force
    }
    if ((Get-FileHash $file -Algorithm $algorithm).Hash -ne $hash.ToUpper()) {
        Remove-Item $file -Force
        Fail "checksum of $name does not match (deleted, run again)"
    }
    return $file
}

# ---------- Clean ----------
Step "BlitQS $version build $build -> $Out"
if (Test-Path $Out) { Remove-Item $Out -Recurse -Force -ErrorAction Stop }
New-Item -ItemType Directory -Force $Out, $cache | Out-Null
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# ---------- Node.js ----------
Step "Node.js $NodeVersion (latest release)"
try {
    $index = Invoke-RestMethod 'https://nodejs.org/dist/index.json'
    $release = $index | Where-Object { $_.version -like "v$NodeVersion.*" } | Select-Object -First 1
    $ver = $release.version
    $zipName = "node-$ver-win-x64.zip"
    $sums = Invoke-RestMethod "https://nodejs.org/dist/$ver/SHASUMS256.txt"
} catch { Fail "cannot read the Node.js release list: $_" }
if (-not $ver) { Fail "no Node.js release v$NodeVersion.x" }
$expected = (($sums -split "`n" | Where-Object { $_ -match " $([regex]::Escape($zipName))$" }) -replace '\s.*$', '').Trim()
$zip = Get-Verified "https://nodejs.org/dist/$ver/$zipName" $zipName $expected 'SHA256'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
    New-Item -ItemType Directory -Force (Join-Path $Out 'node') | Out-Null
    foreach ($name in 'node.exe', 'LICENSE') {
        $entry = $archive.Entries | Where-Object { $_.FullName -eq "node-$ver-win-x64/$name" }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $Out "node\$name"), $true)
    }
} finally { $archive.Dispose() }
Write-Host "OK: node $ver (checksum verified)" -ForegroundColor Green

# ---------- MariaDB ----------
Step "MariaDB $MariaDBVersion (latest release)"
try {
    $latest = Invoke-RestMethod "https://downloads.mariadb.org/rest-api/mariadb/$MariaDBVersion/latest"
} catch { Fail "cannot read the MariaDB release list: $_" }
$mdbRelease = @($latest.releases.PSObject.Properties.Value)[0]
$mdbFile = $mdbRelease.files | Where-Object { $_.file_name -like '*-winx64.zip' } | Select-Object -First 1
if (-not $mdbFile) { Fail "no Windows zip for MariaDB $MariaDBVersion" }
$mdbZip = Get-Verified ($mdbFile.file_download_url -replace '^http:', 'https:') $mdbFile.file_name $mdbFile.checksum.sha256sum 'SHA256'
$tmp = Join-Path $env:TEMP "qms-mariadb-$PID"
Expand-Archive $mdbZip $tmp -Force
$mdbRoot = (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName
$mdbOut = Join-Path $Out 'mariadb'
# The programs BlitQS uses with their DLLs, plus plugins and language files. No headers, tests, debug files,
# static libraries or the duplicate mysql* names, except mysqld.exe: mariadb-install-db runs the server under
# that name.
$mdbPrograms = 'mariadbd.exe', 'mysqld.exe', 'mariadb.exe', 'mariadb-install-db.exe', 'mariadb-admin.exe', 'mariadb-dump.exe',
               'mariadb-check.exe', 'mariadb-upgrade.exe', 'mariadb-upgrade-service.exe'
robocopy (Join-Path $mdbRoot 'bin') (Join-Path $mdbOut 'bin') $mdbPrograms '*.dll' /NFL /NDL /NJH /NJS /NP | Out-Null
foreach ($d in 'share', 'lib\plugin') {
    $src = Join-Path $mdbRoot $d
    if (Test-Path $src) { robocopy $src (Join-Path $mdbOut $d) /E /XF *.pdb *.lib /NFL /NDL /NJH /NJS /NP | Out-Null }
}
foreach ($p in $mdbPrograms) {
    if (-not (Test-Path (Join-Path $mdbOut "bin\$p"))) { Fail "MariaDB: $p missing after extraction" }
}
Get-ChildItem $mdbRoot -File | Where-Object { $_.Name -match 'COPYING|README|THIRDPARTY' } | Copy-Item -Destination $mdbOut
Remove-Item $tmp -Recurse -Force
Write-Host "OK: MariaDB $($mdbRelease.release_id) (checksum verified)" -ForegroundColor Green

# ---------- .NET runtimes (the installer adds them when missing) ----------
Step ".NET $DotnetChannel runtimes"
try {
    $dn = Invoke-RestMethod "https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/$DotnetChannel/releases.json"
} catch { Fail "cannot read the .NET release list: $_" }
$dnRelease = $dn.releases | Where-Object { $_.'release-version' -eq $dn.'latest-release' } | Select-Object -First 1
$dotnetVersion = $dnRelease.'release-version'
$prereqs = Join-Path $dist 'prereqs'
if (Test-Path $prereqs) { Remove-Item $prereqs -Recurse -Force }
New-Item -ItemType Directory -Force $prereqs | Out-Null
foreach ($kind in 'windowsdesktop', 'aspnetcore-runtime') {
    $f = $dnRelease.$kind.files | Where-Object { $_.rid -eq 'win-x64' -and $_.name -like '*.exe' } | Select-Object -First 1
    if (-not $f) { Fail "no win-x64 installer for $kind" }
    $name = Split-Path $f.url -Leaf
    Copy-Item (Get-Verified $f.url $name $f.hash 'SHA512') $prereqs
    Write-Host "OK: $name (checksum verified)" -ForegroundColor Green
}

# ---------- BlitQS Windows and BlitQS Android (served by the screen app, so built before it) ----------
# Both are build outputs (not in git): they land in blitqs_screen_v2\public, which the screen build copies.
# The native apps are Pro only: skipped when their sources are absent (public Community repository).
if (-not $SkipAppBuild -and (Test-Path (Join-Path $repo 'blitqs_windows'))) {
    Step 'BlitQS Windows'
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repo 'blitqs_windows\build.ps1')
    if ($LASTEXITCODE -ne 0) { Fail 'BlitQS Windows build' }
}
if (-not $SkipAppBuild -and (Test-Path (Join-Path $repo 'blitqs_android'))) {
    Step 'BlitQS Android'
    # Only with the existing signing key: a new key would stop installed devices from updating
    if (Test-Path (Join-Path $repo 'blitqs_android\signing\blitqs.keystore')) {
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repo 'blitqs_android\build.ps1')
        if ($LASTEXITCODE -ne 0) { Fail 'BlitQS Android build (JDK 17 + Android SDK, see blitqs_android\build.ps1)' }
    } else {
        Write-Host 'SKIPPED: blitqs_android\signing\blitqs.keystore not found; the APK of the last build is kept' -ForegroundColor Yellow
    }
}
foreach ($f in 'blitqs-windows.exe', 'blitqs-android.apk') {
    if (-not (Test-Path (Join-Path $repo "blitqs_screen_v2\public\$f"))) { Write-Host "WARNING: blitqs_screen_v2\public\$f missing" -ForegroundColor Yellow }
}

# ---------- Web apps ----------
Step 'Web apps'
if (-not $SkipAppBuild) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repo 'build-apps.ps1')
    if ($LASTEXITCODE -ne 0) { Fail 'app build' }
    # Separate Community admin build only needed when the Pro pages exist; without src\pro the normal build is already Community.
    if (($editions -contains 'Community') -and (Test-Path (Join-Path $repo 'admin-interface\src\pro'))) {
        # Admin without the Pro pages (src\modules.js leaves src\pro out of the bundle)
        Write-Host "`n=== admin, Community edition (admin-interface\build-community) ===" -ForegroundColor Cyan
        Push-Location (Join-Path $repo 'admin-interface')
        $env:REACT_APP_EDITION = 'community'; $env:BUILD_PATH = 'build-community'; $env:GENERATE_SOURCEMAP = 'false'; $env:CI = $null
        npm run build
        $code = $LASTEXITCODE
        Remove-Item Env:REACT_APP_EDITION, Env:BUILD_PATH -ErrorAction SilentlyContinue
        Pop-Location
        if ($code -ne 0) { Fail 'admin build (Community edition)' }
    }
}
$apps = @{ admin = 'admin-interface\build'; kiosk = 'blitqs_touchscreen\build'; screen = 'blitqs_screen_v2\dist' }
foreach ($key in $apps.Keys) {
    $src = Join-Path $repo $apps[$key]
    if (-not (Test-Path (Join-Path $src 'index.html'))) { Fail "no build in $src (run without -SkipAppBuild)" }
    Copy-Item $src (Join-Path $Out "apps\$key") -Recurse
}
Write-Host 'OK: apps\admin, apps\kiosk, apps\screen' -ForegroundColor Green

# ---------- Server ----------
Step 'Server'
$server = Join-Path $Out 'server'
New-Item -ItemType Directory -Force $server | Out-Null
$include = 'blitqs2_server.js', 'config.js', 'seedDatabase.js', 'resetAdminPassword.js', 'addIndexes.js', 'fixSlaIndexes.js',
           'package.json', 'package-lock.json', '.env.example', 'helpers', 'middleware', 'models', 'routes', 'templates'
foreach ($item in $include) { Copy-Item (Join-Path $repo "ticketing-system\$item") $server -Recurse }
# BlitQS Pro modules (need a licence key at run time, pro/licence.js); never their tests
if (Test-Path (Join-Path $repo 'ticketing-system\pro')) {
    Copy-Item (Join-Path $repo 'ticketing-system\pro') $server -Recurse
    Remove-Item (Join-Path $server 'pro\tests') -Recurse -Force -ErrorAction SilentlyContinue
}
Push-Location $server
npm ci --omit=dev --no-audit --no-fund
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Fail 'npm ci for the server' }
& node (Join-Path $PSScriptRoot 'build-info.js') (Join-Path $server 'build-info.json')
if ($LASTEXITCODE -ne 0) { Fail 'build information' }
Write-Host 'OK: server with production packages' -ForegroundColor Green

# ---------- .NET programs ----------
$dotnet = @(
    @{ Project = 'blitqs_service\BlitQSService.csproj';                      Dir = 'service' },
    @{ Project = 'blitqs_tray\BlitQSTray.csproj';                            Dir = 'tray' },
    @{ Project = 'blitqs_agent_tray\BlitQSAgent.csproj';                 Dir = 'agent' },
    @{ Project = 'ticket_printer_service\TicketPrinterService.csproj'; Dir = 'print' }
)
# The agent tray is Pro only; skip any project whose sources are absent (public Community repository).
$dotnet = $dotnet | Where-Object { Test-Path (Join-Path $repo $_.Project) }
foreach ($p in $dotnet) {
    Step ".NET: $($p.Project)"
    dotnet publish (Join-Path $repo $p.Project) -c Release -r win-x64 --self-contained false `
        -p:PublishSingleFile=true -p:DebugType=none -p:GenerateDocumentationFile=false -o (Join-Path $Out $p.Dir) --nologo -v q
    if ($LASTEXITCODE -ne 0) { Fail "dotnet publish $($p.Project)" }
}

# ---------- Tools, manual, version ----------
Step 'Tools and manual'
Copy-Item (Join-Path $PSScriptRoot 'tools') (Join-Path $Out 'tools') -Recurse
New-Item -ItemType Directory -Force (Join-Path $Out 'manual') | Out-Null
# User manual and white paper in French and English (manuel-utilisateur[-en].html, livre-blanc[-en].html)
Copy-Item (Join-Path $repo 'Manuals\manuel-utilisateur*.html'), (Join-Path $repo 'Manuals\livre-blanc*.html') (Join-Path $Out 'manual')
Copy-Item (Join-Path $repo 'Manuals\img') (Join-Path $Out 'manual') -Recurse

Step 'Licenses'
Copy-Item (Join-Path $repo 'LICENSE') (Join-Path $Out 'LICENSE.txt')
Copy-Item (Join-Path $repo 'NOTICE') (Join-Path $Out 'NOTICE.txt')
# Written with a BOM: the Pro installer shows EULA-PRO.txt and Inno Setup reads a .txt without BOM as ANSI.
foreach ($doc in @(@('TRADEMARKS.md', 'TRADEMARKS.txt'), @('EULA-PRO.md', 'EULA-PRO.txt'))) {
    $text = [IO.File]::ReadAllText((Join-Path $repo $doc[0]), [Text.Encoding]::UTF8)
    [IO.File]::WriteAllText((Join-Path $Out $doc[1]), $text, (New-Object Text.UTF8Encoding $true))
}
Copy-Item (Join-Path $repo 'CHANGELOG.md') (Join-Path $Out 'CHANGELOG.md')
# The server's installed packages plus the runtime dependencies of the web apps (their builds bundle them)
& (Join-Path $Out 'node\node.exe') (Join-Path $PSScriptRoot 'third-party-notices.js') (Join-Path $Out 'THIRD-PARTY-NOTICES.txt') `
    $server (Join-Path $repo 'admin-interface') (Join-Path $repo 'blitqs_touchscreen') (Join-Path $repo 'blitqs_screen_v2')
if ($LASTEXITCODE -ne 0) { Fail 'third-party notices' }
if (-not (Test-Path (Join-Path $Out 'mariadb\COPYING'))) { Fail 'MariaDB: COPYING (GPLv2 text) missing' }

$commit = (git -C $repo rev-parse --short HEAD) 2>$null
$dirty = if (git -C $repo status --porcelain --untracked-files=no 2>$null) { ' (uncommitted changes)' } else { '' }
@(
    "BlitQS $version (build $build)",
    "Built: $(Get-Date -Format 'yyyy-MM-dd HH:mm')",
    "Edition: Pro",
    "Commit: $commit$dirty",
    "Node.js: $ver",
    "MariaDB: $($mdbRelease.release_id)",
    ".NET runtimes: $dotnetVersion"
) | Set-Content (Join-Path $Out 'VERSION.txt') -Encoding UTF8

$size = (Get-ChildItem $Out -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
Write-Host ("OK: {0} ({1:N0} MB)" -f $Out, $size) -ForegroundColor Green

# ---------- Community edition (derived from the Pro folder) ----------
if ($editions -contains 'Community') {
    Step 'Community edition'
    $cOut = Join-Path $dist 'BlitQS-Community'
    if (Test-Path $cOut) { Remove-Item $cOut -Recurse -Force -ErrorAction Stop }
    Copy-Item $Out $cOut -Recurse
    $proParts = 'server\pro', 'agent', 'apps\screen\blitqs-windows.exe', 'apps\screen\blitqs-android.apk', 'apps\admin', 'EULA-PRO.txt'
    foreach ($p in $proParts) { Remove-Item (Join-Path $cOut $p) -Recurse -Force -ErrorAction SilentlyContinue }
    $communityAdmin = Join-Path $repo 'admin-interface\build-community'
    if (-not (Test-Path (Join-Path $communityAdmin 'index.html'))) {
        # No Pro pages in this repository: the normal admin build is already the Community admin.
        $communityAdmin = Join-Path $repo 'admin-interface\build'
    }
    if (-not (Test-Path (Join-Path $communityAdmin 'index.html'))) { Fail "no admin build in $communityAdmin (run without -SkipAppBuild)" }
    Copy-Item $communityAdmin (Join-Path $cOut 'apps\admin') -Recurse
    if (Get-ChildItem (Join-Path $cOut 'apps\admin\static\js') -Filter *.js | Select-String -Pattern 'presence/heartbeat' -SimpleMatch -List) {
        Fail 'the Community admin build contains Pro pages'
    }
    (Get-Content (Join-Path $cOut 'VERSION.txt')) -replace '^Edition: Pro$', 'Edition: Community' | Set-Content (Join-Path $cOut 'VERSION.txt') -Encoding UTF8
    $size = (Get-ChildItem $cOut -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
    Write-Host ("OK: {0} ({1:N0} MB)" -f $cOut, $size) -ForegroundColor Green
}

# ---------- Installer ----------
if (-not $NoInstaller) {
    Step 'Installer (Inno Setup)'
    $iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") |
        Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $iscc) { Fail 'Inno Setup 6 not found (winget install JRSoftware.InnoSetup), or use -NoInstaller' }
    foreach ($ed in $editions) {
        & $iscc /Q "/DAppVersion=$version" "/DAppBuild=$build" "/DDotnetVersion=$dotnetVersion" "/DDistDir=$dist" "/DEdition=$ed" (Join-Path $PSScriptRoot 'installer\blitqs.iss')
        if ($LASTEXITCODE -ne 0) { Fail "installer compilation ($ed)" }
        $setup = Join-Path $dist "installer\BlitQS-$ed-Setup-$version-build$build.exe"
        Write-Host ("OK: {0} ({1:N0} MB)" -f $setup, ((Get-Item $setup).Length / 1MB)) -ForegroundColor Green
    }
}

# In a Community-only repository (Pro absent) the BlitQS-Pro folder was only intermediate staging.
if (-not $proAvailable -and (Test-Path $Out)) { Remove-Item $Out -Recurse -Force -ErrorAction SilentlyContinue }

Write-Host ("`nDone in {0} s." -f [int]((Get-Date) - $started).TotalSeconds) -ForegroundColor Green
