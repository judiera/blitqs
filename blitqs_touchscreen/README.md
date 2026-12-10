# BlitQS Touchscreen

Customer-facing touchscreen interface for Queue Management System (BlitQS) v2.

## Features
- Multilingual UI (FR/MG/EN) with flag selector
- Flow: choose language → browse services → confirm → print ticket
- Smooth slide animations between views
- Company branding via `/sitepreferences` (logo, colors, names, version)
- Touch-optimized large cards and buttons

## Prerequisites
- Backend running at port `3000` on the same host as touchscreen
- Node.js 14+ and npm installed

## Install & Run
```powershell
cd C:\Users\User\Documents\react\QMS_V2\blitqs_touchscreen
npm install
set REACT_APP_API_URL=http://localhost:3000
npm start
```
App runs on `http://localhost:3003`.

For LAN clients, open `http://<SERVER_IP>:3003` and the app will automatically call:
- Backend: `http://<SERVER_IP>:3000`
- Print service: `http://<SERVER_IP>:3101`

You can still override either endpoint with environment variables.

## Configuration
Branding reads from backend `/sitepreferences`. Common keys:
- `company`, `appName`, `version`, `logo`
- `_colorHead1`, `_colorHead2`, `_colorAccent`, `_colorHeaderBg` (RGBA like "r,g,b,a")

For dialog-free printing, run the separate Windows print host in `ticket_printer_service/` and point the touchscreen at it with `REACT_APP_PRINT_SERVICE_URL=http://localhost:3101`. The touchscreen now posts the ticket payload to that service instead of opening the browser print dialog.

The print stylesheet remains scoped so only the ticket card itself is rendered on paper if you still use the browser preview mode for testing.

Example launcher:

```powershell
cd C:\Users\User\Documents\react\QMS_V2\ticket_printer_service
dotnet run
```

You can also use a local `.env`:
```env
REACT_APP_API_URL=http://localhost:3000
REACT_APP_APP_NAME=BlitQS Touchscreen
REACT_APP_VERSION=v1.0.0
REACT_APP_COMPANY_NAME=BlitQ Solutions
REACT_APP_LOGO_URL=/logo.svg
```

## Project Structure
- `src/App.js`: Orchestrates the flow and slide transitions
- `src/usePreferences.js`: Loads `/sitepreferences` and sets CSS variables
- `src/components/Header.js`: Logo, app name, version, company, flag selector
- `src/components/ServiceMenu.js`: Touch-friendly service grid
- `src/components/FinalConfirm.js`: Confirm/cancel view
- `src/components/PrintView.js`: Ticket display and auto-finish
- `src/styles.css`: Modern theming, gradients, animations

## API Contracts
- `GET /services`: Returns hierarchical services with multilingual fields
- `POST /tickets { serviceID }`: Creates a ticket; response includes `ticketNumber`
- `GET /sitepreferences`: Flat object of branding and color keys

## Theming
Colors and branding are applied through CSS variables set at runtime:
- `--color-primary`, `--color-secondary`, `--color-accent`, `--header-bg`
Header, buttons, menu cards, and print view automatically reflect preferences.

## Troubleshooting
- Backend not starting (Exit Code 1): run `npm run dev` in `ticketing-system` and check logs.
- Services empty: ensure DB seeded via `seedDatabase.js` and backend is reachable.
- Preferences missing: UI falls back to `.env` values.
- Port conflicts: CRA auto-selects another port; keep `REACT_APP_API_URL` pointing to backend.

## Build
```powershell
npm run build
```
Outputs to `build/` for deployment.

## Notes
- Language preference persists in `localStorage.ticketLanguage`
- Slide animations use CSS keyframes (`ts-view-container` with `ts-slide-*` classes)
- Icons for services are auto-assigned emojis based on `serviceCode`
