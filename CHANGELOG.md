# BlitQS changelog

Every program of BlitQS shows the same name, version and build number, for example
`BlitQS 2.0.1 · build 28`. The version comes from `packaging/VERSION`; the build number is the
number of git commits, so each commit is one build. Newest changes first.

## 2.0.1

### Next build: Community and Pro editions

- **Two editions.** Community has everything except the Pro modules: SMS notification, agent
  presence, reports / Excel exports / SLA Analytics / resets, and tokens and prefix numbering.
  Community prints tickets numbered 1, 2, 3. Pro needs a **licence key**, checked offline
  (customer, site, modules, optional end date, optional server PC).
- New admin page **About › BlitQS Pro licence**: licence details, the server's machine code, and
  installing a licence file. **About** shows the edition.
- Without a valid licence, the Pro parts are hidden and their settings are kept.
- **Two installers:** `BlitQS-Pro-Setup-…` and `BlitQS-Community-Setup-…`. Either one updates an
  existing installation, in both directions. The Pro installer accepts `/LICENCE=<file>`.
- **Licences:** Community is now under the **GNU Affero General Public License v3.0** (`LICENSE`);
  Pro is proprietary under `EULA-PRO.md`. The "BlitQS" name and logo are trademarks, covered by
  `TRADEMARKS.md` and granted by neither licence.
  The installers include `TRADEMARKS.txt`; the Pro installer shows the licence agreement
  (`EULA-PRO.txt`) and must be accepted. Program properties and third-party notices no longer
  mention Apache 2.0.
- **Transfers:** **Transfer** now offers *To a service* or *To an agent*. To a service, the customer
  keeps their arrival time; **Urgent** puts them at the head of the queue. **Send the customer back
  to me afterwards**: the agent of the other service (for example the cash desk) gets a **Send
  back to …** button, and the first agent gets the customer at their next *Get Next Ticket*,
  before the queue (Pro: if that agent is not connected, the customer heads their service's
  queue). Accepting a transferred ticket now sets the counter and screens of the agent.
- **New agent page (Agent Caller):** in English or French (FR/EN buttons). The current customer
  is on the left: large ticket number, arrival, wait, time with you, and the calling screen. Next
  to it are the actions, wrap-up codes and notes. On the right are tabs: Queue, On hold,
  Transferred, Messages. Seven counts sit at the top. Keyboard shortcuts (N next, R call,
  C close, H hold, T transfer, Q back to queue, B send back). User manual §7 is updated.
- **Fix:** on the agent page, switching *Priority first / All as regular* no longer takes a
  ticket by itself; the mode applies at the next *Next customer*.
- **Fix:** installing a licence on **About › BlitQS Pro licence** failed on an installed server
  (error 500): the service may not write `config`. The licence now lives in
  `C:\ProgramData\BlitQS\licence\licence.json`; one copied into `config` is still read.
- **Fix:** a licence file saved with a byte-order mark (Notepad, "UTF-8 with BOM") was refused as
  "not a BlitQS licence file".

### Builds 32–34: agent presence

- **Counters & agents** on the Dashboard: each counter with its agent and their state (serving,
  available, inactive, not responding, on break, away, offline), the ticket being served and the
  customers waiting.
- **Agent status:** agents choose Active, On break or Away, with an optional note and duration, on
  the Agent Caller or in the tray app. A reminder appears when the time is over.
- **Wake-up:** an agent who does nothing for 3 min while customers wait gets a full-screen
  message with a sound, a notification or the tray balloon. After 2 more minutes the Dashboard
  shows them as not responding. The admin sets both delays and the sound.
- **Customers nobody can call:** when all the agents of a service are absent, the Dashboard and
  the other agents' screens say which tickets may wait too long. The admin gives the service to
  an active agent until the absent agent is back (today at most) or for good, or leaves it as it
  is. An agent can take it with **I'll take it**. Decisions are saved.

### Build 30: service templates

- **Service templates.** New admin page **Service Templates**, with built-in service lists for 7
  types of company: telecom operator, hospital, bank, public service, airport, medical analysis
  center, and other. Titles are in fr / mg / en, with icons, colours and ticket prefixes. Apply
  one to add the missing services or to replace all of them. Replacing first saves a backup and
  is refused while tickets are open. Administrators make their own templates (new, duplicate,
  from the current services, upload a .json file) and can download any template as a file. The
  setup wizard's Services step links to them.
- **New service icons** in the admin and on the kiosk: medical, laboratory, pharmacy, flight,
  baggage, ID / passport, public office, appointment.
- **Fixed:** on databases created by recent versions, a service could not be deleted once any
  ticket had used it (database link from tickets to services). Past tickets now keep the id of
  their deleted service. Deleting is refused while tickets for that service are still waiting or
  being served, and the service is removed from the agents' lists.

### Build 29 (2026-12-10): SMS notification, stress test

- **SMS notification (optional).** At the kiosk a customer can leave a phone number and receive
  text messages: when only a few people are before them, and when they are called (with the
  counter). It comes in addition to the printed ticket or the token. No number, a wrong number
  or a gateway that is down still gives the ticket. Gateways: SMPP, HTTP, or log only for tests.
  New admin page **SMS notification**: settings, texts in fr / mg / en, test send, activity.
  Phone numbers are kept apart from the tickets and deleted after 30 days.
- **BlitQS Stress Test** (new Windows app, `blitqs_stress_test/`). It plays a busy office against
  a throw-away server and database and reports what would annoy customers. There are 11 tests,
  among them: concurrent kiosks and agents, calls on several screens, double clicks, token mode,
  SMS, a server crash, and a full day in real time. Results are shown in the app and saved as an
  HTML report.
- **Server stress-test mode:** `BLITQS_STRESS_TEST=1` uses its own `<DB_NAME>_stresstest`
  database, created again at each start.
- **Fixed, found by the stress test**
  - A recall and a close of the same ticket at the same moment could put the closed ticket back
    on the calling screens. "Next" then gave the agent that customer again, until the server
    restarted. The in-memory copy of the tickets now only takes the columns each save really
    writes.
  - The "it's your turn" SMS was missed when the agent closed the ticket within 3 seconds of
    calling it. The SMS now leaves as soon as the ticket is called.
- **Installer**
  - A silent install could fail to restart the BlitQS service, because the tray started too
    early. The tray now starts after the service setup.
  - The service setup waits for a service that is still starting or stopping.
  - The `VERSION.txt` of a build no longer says "uncommitted changes" because of files that are
    not part of git.

### Build 28 (2026-12-09)

- **User manual and white paper in French, English and Malagasy.** A FR · EN · MG switch at the
  top right of each page opens the same chapter in another language and remembers the choice.
  The installer's Start-menu shortcut opens the manual in the installer's language.
- **Version and build number everywhere**
  - Admin status bar, login page, start page and Agent Caller.
  - New **About BlitQS** page in the admin (About menu). It shows the admin and server builds,
    warns when they differ, and shows this changelog.
  - Kiosk ⋮ menu and About panel.
  - Calling screen: the editor toolbar, the `[app_name]`, `[app_version]` and `[app_build]` text
    variables, and a small label for the first 10 seconds after the screen starts.
  - BlitQS Tray, BlitQS Agent and BlitQS Windows: tooltips, menus and window titles.
  - Windows service and print service: log line and `/health`.
  - Android app: settings screen, and the APK version code is now the build number.
  - Server: new `GET /version` and `GET /version/changelog` routes; `/display/health` gives the
    version; the startup log line shows the build.
- **Installer**
  - Setup file named `BlitQS-Setup-<version>-build<n>.exe`.
  - Windows "Apps" list shows the build.
  - `CHANGELOG.md` is copied to the installation folder.
- **Removed**
  - The kiosk "Version label" preference (`touchscreen_version`). The kiosk shows the real build.
- **Packaging**
  - `package.ps1` also builds BlitQS Windows and BlitQS Android (with the existing signing key)
    before the calling-screen app that serves them. Their files in `blitqs_screen_v2/public` are
    no longer kept in git.

## 2.0.0

### Build 27 (2026-12-09): data tools

- **Report builder.** Choose a dataset, columns, filters, grouping and totals. Save reports.
  Export as CSV or Excel.
- **Data export.** Tickets, agents, services, counters and other tables, as CSV or Excel.
- **Configuration**
  - Export and import as a ZIP file with the logo and media.
  - Automatic backup before an import.
- **Backups.** Create, download, restore and delete them.
- **Reset utility**, four levels:
  - today's queue;
  - ticket history;
  - numbering;
  - factory reset.

### Build 26 (2026-12-09): ticket prefixes and numbering

- Four numbering choices.
- Optional prefix per service; tickets keep their printed label.
- The serving widget fits long numbers and counter names by stacking them.

### Build 25 (2026-12-09): Android and Windows apps

- **BlitQS for Android.** One APK, set up as a kiosk or a calling screen. It has offline voice and
  prints on the device.
- **BlitQS for Windows.** Full-screen kiosk or calling screen, with silent ticket printing.
- User manual v5, white paper, and an About menu in the admin.

### Build 24 (2026-12-08)

- Demo mode: the demo accounts are not forced to change their password.

### Build 23 (2026-12-08)

- Installer: the service can rewrite the demo mode flag.

### Build 22 (2026-12-08)

- User manual v4: demo mode, tray database connection, license.

### Build 21 (2026-12-08): demo mode

- Demo panel on the start page.
- Separate demo database with a generated agency, six months of history and live activity.

### Build 20 (2026-12-08)

- BlitQS Tray: the database window fits its controls.

### Build 19 (2026-12-08): BlitQS

- Product renamed BlitQS, under the Apache 2.0 license.
- Dependency fixes.
- Database connection settings in the tray.

### Build 18 (2026-12-08)

- Installer update fixes:
  - the tray restarts after a silent install;
  - quiet health check.

### Build 17 (2026-12-08): server installer

- Windows installer with an embedded MariaDB and a setup script.
- The admin password must be changed at first sign-in.

### Build 16 (2026-12-07)

- Installed copy:
  - Windows service;
  - separate data folder;
  - distribution package.

### Build 15 (2026-12-07)

- Production mode: one server process serves all the built apps.

### Build 14 (2026-12-07)

- Merge of the logo upload and CSV import work (pull request #1).

### Build 13 (2026-12-07)

- Logo upload.
- CSV import and export for services, agents and wrap-up codes.
- Import updates existing rows and has a dry-run preview.

### Build 12 (2026-12-07): token mode

- Pre-printed tokens instead of printed tickets.

### Build 11 (2026-12-07)

- SLA management and wrap-up codes.
- Ticket details.
- Agent tray app.
- User manual.

### Build 10 (2026-12-07)

- A counter can call on one or more screens.
- Agents no longer choose the screen.

### Build 9 (2026-12-07)

- BlitQS Tray, which starts and watches all the services.
- Ticket print service.
- Single README.

### Build 8 (2026-12-07)

- Kiosk redesign with a theme system.

### Build 7 (2026-12-07)

- Admin redesign in a Windows desktop style.
- Setup wizard.
- Allowed counters per agent.

### Build 6 (2026-12-07)

- New calling screen with a layout editor; it replaces the old screen app.

### Build 5 (2026-12-07)

- Screen themes per screen, screen names and allowed counters on the server.

### Build 4 (2026-12-07)

- Unused files removed; real admin logo.

### Build 3 (2026-12-07)

- API reads served from memory.
- Ticket numbering and history fixes.

### Build 2 (2025-12-26)

- Unused legacy files removed from the admin.

### Build 1 (2025-12-09)

- First version.
