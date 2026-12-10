# BlitQS Tray

Windows notification-area app that supervises all BlitQS services on the server.
It has two modes (tray menu → **Mode**):

| Mode | Services |
|---|---|
| **Production** | BlitQS server: one Node process serving the API (3000) and the built admin (3001), kiosk (3003) and display screen (3004); print service (3101) |
| **Development** | one dev server per app: backend (3000), admin (3001), kiosk (3003), display screen (3004), voice (3100), print service (3101) |

Production needs the built apps: run `build-apps.ps1` in the BlitQS folder first (again after each change to an app).
A new configuration starts in Production when the builds exist, else in Development.
Switching mode stops the services the tray runs, replaces the service list with the default one for that mode and starts it;
edits made to the service list in the configuration file are lost.

**Windows service.** When the service **BlitQS Server** (`BlitQSServer`, see `blitqs_service/` and
`packaging/tools/install-service.ps1`) is installed, the production server entry is that service:
Start / Stop / Restart go through Windows (an administrator prompt appears only if the right to control
it is missing), its state comes from Windows plus the port check, and the log shown is the service's
`server_<date>.log`. The tray does not restart it itself; the service does.

**Installed copy.** In the installed folder (`tray\` next to `server\` and `node\`), the tray always uses
the production list (BlitQS server, print service `print\TicketPrinterService.exe`), shows no Mode menu,
keeps its settings in `blitqs-tray-installed.json` and its logs in `%ProgramData%\BlitQS\logs`.

It replaces `start-all.ps1`: it starts the services, restarts any that crash,
and keeps their logs.

## Features

- **Tray icon color** shows overall health: green = all running, blue = starting/stopping,
  amber = some stopped, red = a service crashed or is not responding, gray = nothing running.
- **Right-click menu**: per-service Start / Stop / Restart / Open in browser / Show log,
  plus Start all / Stop all / Restart all, open admin, **Mode**, open logs folder, edit configuration,
  and **Launch at Windows login**.
- **Status & logs window** (double-click the icon): state, port, PID, uptime and
  auto-restart count per service, with each service's live console output.
- **Auto-restart**: a service that exits unexpectedly is restarted after 5 s,
  at most 3 times in 10 minutes, then left stopped with a notification.
- **Notifications** when a service crashes, stops answering, or comes back.
- **Logs** are written to `logs/<service>_<date>.log` in the BlitQS folder.
- **Database connection…** (menu): edit, test and save the server's `DB_*` settings, then restart it. For the
  Windows service the window opens elevated (UAC), since `server.env` is readable by administrators only; from the
  source folder it edits `ticketing-system.env`. The test runs `ticketing-system/helpers/testDatabase.js` with the
  server's Node.js. The previous file is kept as `.bak`.

Services already running when the tray starts (for example from `start-all.ps1`)
show as **Running (external)**. Use **Restart (take over)** to manage them from the tray.
Exiting the tray stops the services it started.

## Build and run

Requires the .NET 9 SDK (already used by the print service).

```powershell
cd blitqs_tray
dotnet build -c Release
.\bin\Release\net9.0-windows\BlitQSTray.exe
```

Single-file exe (needs the .NET 9 Desktop Runtime on the target machine):

```powershell
dotnet publish -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true -o publish
```

If the exe is not inside the BlitQS folder, set `rootDir` in the configuration.

## Configuration

`%LOCALAPPDATA%\BlitQSTray\blitqs-tray.json` is created on first run (tray menu → Edit configuration…).
Restart the tray after editing it.

| Setting | Meaning |
|---|---|
| `rootDir` | QMS_V2 folder; auto-detected when the exe is inside it |
| `mode` | `production` or `development` (change it from the tray menu) |
| `startAllOnLaunch` | start all `autoStart` services when the tray starts |
| `notifications` | Windows notifications on/off |
| `services[]` | `key`, `name`, `dir` (relative to root), `command` (run via cmd.exe), `port`, `openUrl`, `autoStart`, `autoRestart`, `startupTimeoutSeconds`, `env` |
