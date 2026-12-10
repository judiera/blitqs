# Documentation de l'API - BlitQS (Ticketing System)

Version: 1.0
Base URL (dev): `http://localhost:3000`

Authentification
- Méthode: JWT via header `x-auth-token`.
- Endpoints d'auth: `/auth/register`, `/auth/login`.
- Token valide pendant 1 heure par défaut.

Conventions générales
- Les réponses en erreur renvoient `{ error: 'message' }` ou status code approprié.
- Les routes protégées demandent le header `x-auth-token` avec le token JWT renvoyé par `/auth/login`.
- Les identifiants numériques dans les routes sont souvent contraints avec `:id(\\d+)`.

Table des matières
- /auth
- /agents
- /services
- /tickets
- /sitepreferences
- /wrapUpCodes
- /statusCodes
- /media-api
- /display-configs
- /messages
- /slas
- /voice
- /system

---


## /auth

- POST `/auth/register` (public/admin depending on code)
  - **Body parameters:**
    - `agentName` (string, required)
    - `password` (string, required)
    - `serviceCodeList` (array of string, optional)
    - `priorityServiceCodeList` (array of string, optional)
    - `screenID` (integer, optional)
    - `agentCounter` (string, optional)
    - ... (other fields allowed)
  - **Example request:**
    ```json
    {
      "agentName": "admin",
      "password": "secret",
      "serviceCodeList": ["A", "B"],
      "priorityServiceCodeList": ["A"],
      "screenID": 1,
      "agentCounter": "C1"
    }
    ```
  - **Response:** `201 Created`
    ```json
    {
      "agentID": 1,
      "agentName": "admin",
      "serviceCodeList": ["A", "B"],
      ...
    }
    ```

- POST `/auth/login` (public)
  - **Body parameters:**
    - `agentName` (string, required)
    - `password` (string, required)
  - **Example request:**
    ```json
    {
      "agentName": "admin",
      "password": "secret"
    }
    ```
  - **Response:**
    ```json
    {
      "token": "<JWT>"
    }
    ```

- GET `/auth/protected` (protected)
  - **Headers:**
    - `x-auth-token`: (string, required)
  - **Response:**
    - `200 OK` if token is valid
    - `401 Unauthorized` if token is missing/invalid

Middleware exposés
- `router.auth` : middleware attaché (vérifie `x-auth-token`) — utilisé dans d'autres routes.
- `router.adminAuth` : vérifie que le rôle dans le token est `admin`.

---

## /agents

- POST `/agents/register` (admin only)
  - body: `{ agentName, password, serviceCodeList[], priorityServiceCodeList[], screenID, agentCounter, counterID, role, roleId }`
  - response: `201` Agent (sans password)

- PUT `/agents/update/:id` (admin only)
  - body: fields to update
  - `allowedCounters`: `null` = all counters, or a non-empty list of counter ids (register and update). An agent sitting at a counter that is no longer allowed leaves it.

- Counters: `POST /counters` and `PUT /counters/:id` take `screenID` as `"1,3"` or `[1, 3]` (null = all screens). Calls of agents at the counter are shown on those screens.
- PUT `/tickets/call` body `{ ticketID, screenId? }`: without `screenId`, the call goes to the screens of the agent's counter. GET `/display/tickets/assigned?screenId=N` returns the calls for screen N (including those sent to all screens).

- PUT `/agents/:id/counter` (the agent, or an admin)
  - body: `{ counterID }` (or `{ counter: name }`), `null` to leave. 403 if the counter is not in the agent's `allowedCounters`.

- GET `/agents` (public)
  - liste des agents

- GET `/agents/:id` (public)
  - retourne l'agent (sans password)

- DELETE `/agents/:id` (admin only)

- Connexion : POST `/auth/login` `{ agentName, password }` -> `{ token, mustChangePassword? }`. Avec un mot de passe par défaut (`admin`, ou égal au nom), le jeton ne sert qu'à PUT `/auth/password` `{ currentPassword, newPassword }` (6 caractères minimum), qui renvoie un jeton normal ; les autres routes répondent 403 `PASSWORD_CHANGE_REQUIRED`.

- PUT `/agents/:id/updateServiceList` (update service lists)
  - body: `{ serviceCodeList?, priorityServiceCodeList? }`

- GET `/agents/counters` (protected)

- GET `/agents/me` (protected)
  - retourne l'agent correspondant au token

- GET `/agents/performance` (public)
  - renvoie stats de performance (résolution moyenne, tickets fermés)

---

## /services

- POST `/services` (admin only)
  - body: multilingual fields or legacy `description`, `parent`, `hasChild`, `slaID`

- GET `/services` (public)
  - liste complète

- GET `/services/:id` (public)

- PUT `/services/:id` (admin only)

- DELETE `/services/:id` (admin only)

- GET `/services/analytics/orphans` (protected)
  - retourne les services 'orphelins' (sans agent éligible)

---


## /tickets

Principaux statuts (constantes utilisées dans le backend):
```
{ DRAFT: -1, NEW: 0, ASSIGNED: 1, HOLD: 2, TRANSFERRED: 3, CLOSED: 4, CANCELLED: 5 }
```

- POST `/tickets` (public)
  - **Body parameters:**
    - `serviceID` (integer, required)
  - **Example request:**
    ```json
    {
      "serviceID": 1
    }
    ```
  - **Response:** `201 Created`
    ```json
    {
      "id": 123,
      "number": "A001",
      "serviceID": 1,
      "statusID": 0,
      ...
    }
    ```

- GET `/tickets/list` (public)
  - **Query parameters:**
    - `startDate` (string, optional, format: YYYY-MM-DD)
    - `endDate` (string, optional, format: YYYY-MM-DD)
    - `agentID` (integer, optional)
    - `serviceID` (integer, optional)
    - `statusID` (integer, optional)
    - `page` (integer, optional)
    - `limit` (integer, optional)
  - **Example request:**
    ```http
    GET /tickets/list?startDate=2023-01-01&endDate=2023-01-31&statusID=0&page=1&limit=10
    ```
  - **Response:**
    ```json
    {
      "tickets": [ { ... } ],
      "pagination": { "total": 100, "page": 1, "limit": 10, "totalPages": 10 }
    }
    ```

- GET `/tickets/:id/sla` (public)
  - **Path parameter:**
    - `id` (integer, required)
  - **Response:**
    ```json
    {
      "ticket": { ... },
      "sla": { ... }
    }
    ```

- PUT `/tickets/:id/assign` (public/admin)
  - **Path parameter:**
    - `id` (integer, required)
  - **Body parameters:**
    - `newAgentId`/`newAgentID`/`agentID` (integer, optional)
    - `newCounterName`/`counterName` (string, optional)
    - `newStatusCode`/`statusID` (integer, optional)
  - **Example request:**
    ```json
    {
      "newAgentId": 2,
      "newCounterName": "C2",
      "newStatusCode": 1
    }
    ```

- POST `/tickets/ticketForMe` (protected)
  - **Body parameters:**
    - `agentID` (integer, optional)
    - `treatPriorityAsRegular` (boolean, optional)
  - **Example request:**
    ```json
    {
      "agentID": 2,
      "treatPriorityAsRegular": false
    }
    ```
  - **Response:**
    ```json
    {
      "ticket": { ... },
      "breachSuggestion": "Take breached ticket #123"
    }
    ```

- PUT `/tickets/changeStatus` (protected)
  - **Body parameters:**
    - `ticketID` (integer, required)
    - `newStatusID` (integer, required)
  - **Example request:**
    ```json
    {
      "ticketID": 123,
      "newStatusID": 4
    }
    ```

...existing code...

---

## /sitepreferences

- GET `/sitepreferences` (public)
  - retourne toutes préférences sous la forme d'un objet clef/valeur

- GET `/sitepreferences/:key` (public)

- PUT `/sitepreferences/:key` (protected)
  - body: `{ value }` — upsert

---

## /wrapUpCodes

- POST `/wrapUpCodes` (public)
- GET `/wrapUpCodes`
- GET `/wrapUpCodes/:id`
- PUT `/wrapUpCodes/:id`
- DELETE `/wrapUpCodes/:id`

---

## /statusCodes

- POST `/statusCodes`
- GET `/statusCodes`

---

## /media-api

- GET `/media-api/list` (public)
  - retourne la liste des fichiers media présents dans `media/`

- POST `/media-api/upload` (protected)
  - form-data field `file`
  - limite 200MB, types: mp4/webm/ogg/mov/m4v/jpg/jpeg/png/gif

Les fichiers sont servis statiquement via `/media/<filename>`.

---

## /display-configs

Display screen themes (layouts), saved by name, each for a screen number (`screenId`, the number agents and counters use) or for all screens (`screenId: null`). A layout (`config`) is `{ widgets: [...], screenWidth, screenHeight, gridSize, cardProps, canvasBg, version }`. Names are unique (case-insensitive, max 100 characters); a duplicate name returns 409.

`isActive` means "in use": each screen number has at most one theme in use, and so does "all screens". A screen shows its own theme in use, else the theme in use for all screens.

- GET `/display-configs` (public): list without layout data `[{ id, name, description, screenId, isActive, widgetCount, createdAt, updatedAt }]`
- GET `/display-configs/screens` (public): known screens: named ones (site preference `display_screens` = `[{ id, name }]`) plus numbers used by counters, agents (except 0) and themes: `[{ screenId, name, counters: [names], themes }]`
- GET `/display-configs/for-screen/:screen` (public): the theme that screen shows, or `null`
- GET `/display-configs/active` (public): the theme in use for all screens, or `null`
- GET `/display-configs/by-name/:name` (public): one theme by name
- GET `/display-configs/:id` (public): one theme with its data
- GET `/display-configs/:id/export` (public): download as a `.blt` file (JSON)
- POST `/display-configs` (admin): `{ name, config, screenId?, description?, isActive? }`
- POST `/display-configs/import` (admin): upload a file under a name. Same body, where `config` is the file content: a layout, a `.blt` export or a bare widget list.
- PUT `/display-configs/:id` (admin): `{ name?, description?, config?, screenId?, isActive? }`. `isActive: true` puts it in use on its screen (the previous one there stops).
- DELETE `/display-configs/:id` (admin)

---

## /messages

- POST `/messages/broadcast` (protected)
  - body: `{ message }` — diffuse à tous les agents

- GET `/messages/inbox` (protected)
- DELETE `/messages/:messageId` (protected)
- DELETE `/messages` (protected) — clear all

---

## /slas

- GET `/slas`
- GET `/slas/:id`
- POST `/slas` (admin)
- PUT `/slas/:id` (admin)
- DELETE `/slas/:id` (admin, and will prevent deletion if services use it)

---

## /voice

- GET `/voice/announce?text=...&lang=fr` (public)
  - Streams WAV audio generated with espeak/espeak-ng. Requires TTS engine installed on server.

- POST `/voice/generate` (public)
  - Currently returns a hint; prefer `/voice/announce` for streaming

---

## /system

- GET `/system/status` (protected)
- POST `/system/start/:service` (protected)
- POST `/system/stop/:service` (protected)
- POST `/system/restart/:service` (protected)

Services connus: `touchscreen`, `screen`, `voice` (backend cannot start/stop itself)

---

## Modèles et exemples (extraits)

- Ticket (exemple minimal):
```
{
  id, number, serviceID, statusID, agentID, createdAt, updatedAt, showTime, showingLabel
}
```

- Agent (extrait):
```
{
  agentID, agentName, serviceCodeList: [], priorityServiceCodeList: [], agentCounter, screenID, role
}
```

---

Remarques finales
- Le JWT secret est codé en dur (`your_jwt_secret`) dans le code exemple — utilisez une variable d'environnement en production.
- Beaucoup d'endpoints acceptent plusieurs variantes de noms de champs (camelCase / snake_case) pour compatibilité.
- Si vous voulez, je peux générer un fichier OpenAPI 3.0 (yaml/json) basé sur ces routes pour importer dans Swagger / Postman.

---

Fichiers générés: `ticketing-system/docs/API_DOCS.md` (cette page) — pour demande OpenAPI, répondez "Oui, génère OpenAPI".

*** Fin de la documentation ***
