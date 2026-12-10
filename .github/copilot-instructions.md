
# Copilot Instructions for QMS_V2

QMS_V2 is a monorepo for a Queue Management System with:
- **React frontends** (admin-interface, blitqs_screen, blitqs_touchscreen)
- **Express/Sequelize backend** (ticketing-system)

## Architecture & Data Flow

- **Frontend/Backend split:**
  - `admin-interface/`: React (CRA) admin/agent UI, API via `src/api.js` (Axios)
  - `blitqs_screen/`, `blitqs_screen_v2/`, `blitqs_touchscreen/`: display/touch UIs, each with their own React app
  - `ticketing-system/`: Express REST API, Sequelize (MySQL), entry: `blitqs2_server.js`
- **API:** JWT auth (`/auth/login`), token in `x-auth-token` header, routes: `/tickets`, `/services`, `/agents`, etc.
- **Data:**
  - MySQL on `localhost:3307`, DB: `qmsv2` (see `models/index.js`)
  - Models: `Ticket`, `Agent`, `Services`, `SitePreference`, etc. (see `ticketing-system/models/`)
  - Service tree: hierarchical, multilingual fields (`title_fr/mg/en`)
  - Preferences: key-value, colors as `r,g,b,a` strings

## Developer Workflows

- **Backend:**
  - Start: `cd ticketing-system; npm start` (prod) or `npm run dev` (nodemon)
  - Tests: `npm test` (Jest, see `tests/`)
  - DB auto-migrates on boot (`sequelize.sync({ alter: true })`), seeds via `seedDatabase.js`
- **Frontend:**
  - Start: `cd admin-interface; npm start` (CRA, port 3001 if 3000 busy)
  - LAN: `npm start:lan` (see `package.json`)
  - Build: `npm run build`
- **Reset admin password:** Run `resetAdminPassword.js` in `ticketing-system/`

## Project Conventions & Patterns

- **Auth:**
  - Middleware: `routes/auth.js` exports both router and `auth` middleware (`router.auth = auth`)
  - Use: `const auth = require('./auth').auth;` in routes
- **Ticket status codes:**
  - Numeric constants in both backend (`routes/tickets.js`) and frontend; keep in sync
- **Agent model:**
  - `serviceCodeList`/`priorityServiceCodeList` stored as JSON strings, auto-parsed via getter/setter
  - Passwords auto-hashed on create
- **History logging:**
  - Use default export from `helpers/logHistory.js`: `logHistory(ticketID, statusID, agentID, newServiceID, message)`
- **Tests:**
  - Jest tests import named functions from `routes/tickets.js` (not exported by default)
  - If refactoring, export functions or update tests to use HTTP
- **Frontend API:**
  - `src/api.js` handles token, baseURL from `REACT_APP_API_URL`
  - Auth bypassed in dev (`App.js`), re-enable for prod
- **ServicePicker:**
  - Loads `/services` and `/sitepreferences`, builds tree from `parent` refs
  - Color parsing: `r,g,b,a` → `rgba(r,g,b,alpha)` (normalize alpha)
- **Multilingual:**
  - Service fields and ticket templates support `fr`, `mg`, `en`
  - Language stored in `localStorage.ticketLanguage`

## Integration Contracts

- **Services API:**
  - Each service: `serviceCode`, `description`, `parent`, `hasChild` ('yes'/'no'), multilingual fields
- **Preferences API:**
  - Flat object `{ key: value }`, colors as `r,g,b,a` strings
- **Ticket flow:**
  1. User selects service → `POST /tickets`
  2. Agent assigns ticket via `POST /tickets/ticketForMe`
  3. Status changes via `PUT /tickets/changeStatus`
  4. Display screens poll for tickets

## Gotchas & Tips

- Tests expect named exports from `routes/tickets.js` (historical)
- `logHistory` is default export, but tests mock as named
- `Services.hasChild` is string, not boolean
- Media files: static via `/media`, uploads to `ticketing-system/media/`
- For display/touchscreen UIs, see respective `src/` folders for widget/component patterns

For more: see `seedDatabase.js` (defaults), `routes/tickets.js` (queue logic), and `admin-interface/src/api.js` (API usage).
