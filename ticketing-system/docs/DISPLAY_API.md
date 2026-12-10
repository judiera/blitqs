# Display Screen API Routes (PUBLIC)

## Overview

These are **PUBLIC routes** that do **NOT require authentication**. They are specifically designed for display screens (blitqs_screen_v2, blitqs_screen, blitqs_touchscreen) to fetch live queue data without needing user credentials.

**Base URL:** `http://localhost:3000/display`

---

## Endpoints

### 1. **GET /display/tickets/assigned**

Fetch assigned tickets (actively being served at counters).

**Parameters:**
- `limit` (optional, default: 50, max: 100) - Number of tickets per page
- `page` (optional, default: 1) - Page number for pagination

**Query:**
```
GET /display/tickets/assigned?limit=50&page=1
```

**Response:**
```json
{
  "tickets": [
    {
      "id": 123,
      "ticketNumber": 42,
      "counterName": "Counter 1",
      "agentName": "John Doe",
      "statusID": 1,
      "showingLabel": 1,
      "createdAt": "2026-01-23T15:00:00Z",
      ...
    },
    ...
  ],
  "pagination": {
    "total": 15,
    "page": 1,
    "limit": 50,
    "totalPages": 1
  }
}
```

---

### 2. **GET /display/tickets/waiting**

Fetch waiting tickets (in queue, not yet assigned).

**Parameters:**
- `limit` (optional, default: 50, max: 100)
- `page` (optional, default: 1)

**Query:**
```
GET /display/tickets/waiting?limit=50&page=1
```

**Response:** Same structure as `/assigned`

---

### 3. **GET /display/tickets/all**

Fetch all tickets with `showingLabel=1` (any status).

**Parameters:**
- `statusID` (optional) - Filter by specific status (0=waiting, 1=assigned, 2=serving, 3=completed)
- `limit` (optional, default: 50, max: 100)
- `page` (optional, default: 1)

**Query:**
```
GET /display/tickets/all?limit=50&page=1
GET /display/tickets/all?statusID=1&limit=20
```

**Response:** Same structure as `/assigned`

---

### 4. **GET /display/tickets/count**

Get count of tickets by status (useful for counter badges/statistics).

**Query:**
```
GET /display/tickets/count
```

**Response:**
```json
{
  "waiting": 5,
  "assigned": 3,
  "serving": 2,
  "completed": 127,
  "total": 137
}
```

---

### 5. **GET /display/services**

Fetch all services (for service picker).

**Query:**
```
GET /display/services
```

**Response:**
```json
[
  {
    "id": 1,
    "serviceCode": "ATM",
    "description": "ATM Withdrawal",
    "title_en": "ATM Withdrawal",
    "title_fr": "Retrait ATM",
    "title_mg": "Fisinganana ATM",
    "parent": null,
    "hasChild": "no",
    ...
  },
  ...
]
```

---

### 6. **GET /display/sitepreferences**

Fetch site preferences (colors, branding, settings).

**Query:**
```
GET /display/sitepreferences
```

**Response:**
```json
{
  "primaryColor": "25,118,210",
  "secondaryColor": "255,193,7",
  "brandName": "Queue Management System",
  "theme": "light",
  ...
}
```

---

### 7. **GET /display/health**

Health check endpoint (useful for monitoring/liveness probes).

**Query:**
```
GET /display/health
```

**Response:**
```json
{
  "status": "ok",
  "timestamp": "2026-01-23T15:30:45.123Z"
}
```

---

## Usage Examples

### Frontend (React/blitqs_screen_v2)

```javascript
// Fetch assigned tickets every 5 seconds
const fetchAssignedTickets = async () => {
  const res = await fetch('http://localhost:3000/display/tickets/assigned?limit=50');
  const data = await res.json();
  return data.tickets;
};

// Fetch ticket counts
const fetchCounts = async () => {
  const res = await fetch('http://localhost:3000/display/tickets/count');
  return res.json();
};
```

### Using Axios (as in blitqs_screen_v2)

```javascript
import api from './api';

// Get assigned tickets
const res = await api.get('/display/tickets/assigned', {
  params: { limit: 50 }
});

// Get counts
const counts = await api.get('/display/tickets/count');
```

---

## Features

✅ **No Authentication Required** - Public access without JWT tokens
✅ **Pagination Support** - Limit and page parameters
✅ **Filtering** - Filter by status, pagination
✅ **Logging** - Console logs with `[Display API]` prefix for debugging
✅ **CORS Enabled** - Works from any frontend domain
✅ **Rate Limiting Ready** - Can be added later if needed

---

## Security Considerations

Since these endpoints are **public**, they are designed to:
1. Only return data with `showingLabel=1` (tickets marked for display)
2. Only return basic ticket info (numbers, counter names, status)
3. Never return sensitive data (agent details, service costs, etc.)

If you need to restrict access to specific displays, you can:
1. Add IP whitelisting on the network
2. Add an optional API key parameter
3. Use reverse proxy authentication

---

## Integration with blitqs_screen_v2

The ContainerWidget now uses `/display/tickets/assigned`:

```javascript
// In ticketApi.js
export const fetchAssignedTickets = async () => {
  const res = await api.get('/display/tickets/assigned', {
    params: { limit: 50 }
  });
  return res.data.tickets;
};

// Auto-polls every 5 seconds (configurable in properties)
```

---

## Error Handling

All endpoints return proper HTTP status codes:

```
200 OK - Request successful
400 Bad Request - Invalid parameters
500 Internal Server Error - Database error
```

Error responses include `{ error: "message" }`

---

## Logging

All requests are logged with the prefix `[Display API]`:

```
[Display API] GET /display/tickets/assigned - limit: 50, page: 1
[Display API] GET /display/tickets/count
```

Check server console to debug API calls.
