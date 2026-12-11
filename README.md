# BlitQS — Community Edition

A queue management system for service agencies:

- **Customers** take a ticket at a touchscreen kiosk.
- **Agents** call tickets from their counter.
- **Display screens** show each call with a chime and a spoken announcement.

The interface is in French, Malagasy and English.

BlitQS is **open core**. This repository is the free, open-source **Community** edition, under the [GNU Affero General Public License v3.0](LICENSE). A commercial **Pro** edition is available separately (see [Editions](#editions)).

## Features

- Touchscreen **kiosk** for taking printed tickets, numbered in sequence.
- **Agent** interface: call the next customer, hold, transfer, requeue and close.
- **Display screens** with a widget layout editor, a chime, and an offline voice announcement (no audio files or network).
- **Administration**: services, counters, agents, display screens, preferences, and a guided setup wizard.
- Service templates, company logo, CSV import and export.
- Backup, restore and configuration transfer.
- Runs on Windows with an embedded database, or against your own MySQL / MariaDB.

## Download

**[⬇ Download the Windows installer (latest release)](https://github.com/judiera/blitqs/releases/latest)**

Run `BlitQS-Community-Setup-<version>-build<n>.exe` as administrator on the PC that will be the server (Windows 10 or 11, 64-bit) and choose **Embedded database**. It installs everything it needs: the database, the .NET runtimes, the Windows service and the firewall rules. At the end it opens the admin; then open `http://<server>:3001/welcome` on the other devices.

The installer is not code-signed yet: if Windows SmartScreen warns you, click **More info**, then **Run anyway**.

## Getting started

**Option A — build the installer yourself:**

```powershell
.\packaging\package.ps1
```

This produces `dist\installer\BlitQS-Community-Setup-<version>-build<n>.exe`. It needs [Inno Setup 6](https://jrsoftware.org/isinfo.php) (`winget install JRSoftware.InnoSetup`).

**Option B — from source** (for development):

1. Install [Node.js](https://nodejs.org/) 18+ and a MySQL 8 / MariaDB database.
2. Copy each `.env.example` to `.env` and fill it in (database connection and a `JWT_SECRET`).
3. `npm install` in `ticketing-system`, `admin-interface`, `blitqs_touchscreen` and `blitqs_screen_v2`.
4. Start the backend (`ticketing-system`) and each app (`npm start`), or build the apps with `.\build-apps.ps1` and serve them from the backend.

Sign in to the administration as `admin` / `admin`; you are asked to set a new password at once.

## Documentation

The illustrated user manual (French and English) is in [Manuals/manuel-utilisateur.html](Manuals/manuel-utilisateur.html) — open it in any browser.

## Editions

| | Community (this repo) | Pro |
|---|---|---|
| Price / licence | Free, AGPL-3.0 | Commercial licence |
| Kiosk, agents, display screens, admin | ✓ | ✓ |
| Printed sequential tickets | ✓ | ✓ |
| Backup / restore, CSV export | ✓ | ✓ |
| SMS notifications | — | ✓ |
| Agent presence (status, wake-up, covers) | — | ✓ |
| Reports, Excel exports, SLA analytics | — | ✓ |
| Pre-printed tokens, service prefixes | — | ✓ |
| Native Windows / Android kiosk & screen apps, agent tray | — | ✓ |
| Windows installer | ✓ | ✓ |
| Support | — | ✓ |

The Pro edition unlocks its modules with an offline licence key. It is distributed separately, under a proprietary licence ([EULA-PRO.md](EULA-PRO.md)).

## License

The Community edition is free and open source under the **GNU Affero General Public License v3.0** — see [LICENSE](LICENSE) and [NOTICE](NOTICE). "BlitQS" and the BlitQS logo are trademarks and are **not** granted by the licence — see [TRADEMARKS.md](TRADEMARKS.md).
