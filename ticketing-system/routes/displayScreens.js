/**
 * Display Screen Routes (PUBLIC - NO AUTH REQUIRED)
 * ================================================
 * 
 * These routes are specifically designed for public display screens
 * (blitqs_screen_v2, blitqs_screen, etc.) and do NOT require authentication.
 * 
 * Routes:
 * -------
 * GET /display/tickets/assigned
 *   - Get assigned tickets for display (statusID=1, showingLabel=1)
 *   - Query: limit (default: 50), page (default: 1)
 *   - Returns: { tickets: [...], pagination: {...} }
 * 
 * GET /display/tickets/waiting
 *   - Get waiting tickets for display (statusID=0, showingLabel=1)
 *   - Query: limit (default: 50), page (default: 1)
 *   - Returns: { tickets: [...], pagination: {...} }
 * 
 * GET /display/tickets/all
 *   - Get all tickets with showingLabel=1 (any status)
 *   - Query: statusID (optional), limit (default: 50), page (default: 1)
 *   - Returns: { tickets: [...], pagination: {...} }
 * 
 * GET /display/services
 *   - Get all services (no auth required)
 *   - Returns: array of services
 * 
 * GET /display/sitepreferences
 *   - Get site preferences (colors, themes, etc.)
 *   - Returns: key-value object
 */

const express = require('express');
const router = express.Router();
const store = require('../helpers/memoryStore'); // all reads below come from memory
const { screensInclude } = require('../helpers/screens');

const pick = (row, keys) => Object.fromEntries(keys.map(k => [k, row[k]]));

/** One page of rows (already sorted) in the { tickets, pagination } shape screens expect. */
const paged = (rows, page, limit) => ({
  tickets: rows.slice((page - 1) * limit, page * limit),
  pagination: {
    total: rows.length,
    page,
    limit,
    totalPages: Math.ceil(rows.length / limit),
  },
});

/** Items enabled and inside their optional [startAt, endAt] window. */
const isLive = (now) => (i) => i.enabled
  && (i.startAt == null || new Date(i.startAt) <= now)
  && (i.endAt == null || new Date(i.endAt) >= now);

/**
 * GET /display/tickets/assigned
 * Get assigned tickets for display screens
 */
router.get('/tickets/assigned', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 50, 100); // Max 100
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const offset = (page - 1) * limit;
    const screenId = req.query.screenId;

    console.log(`[Display API] GET /display/tickets/assigned - limit: ${limit}, page: ${page}, screenId: ${screenId ?? 'ALL'}`);

    // ASSIGNED and shown, optionally only for one display
    const byScreen = screenId !== undefined && screenId !== null && screenId !== '';
    const rows = store.tickets.filter(t => t.statusID === 1 && t.showingLabel === 1
      && (!byScreen || screensInclude(t.screenId, screenId))); // a call can go to several screens, or all

    res.json(paged(rows, page, limit));
  } catch (error) {
    console.error('[Display API] Error fetching assigned tickets:', error.message);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /display/tickets/waiting
 * Tickets still in the queue (status NEW), in the order agents take them (oldest first).
 * Query: limit (max 100), page, serviceIds (optional comma-separated service codes).
 * Note: showingLabel is NOT a filter here, it only becomes 1 once a ticket is called.
 */
router.get('/tickets/waiting', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 50, 100);
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const offset = (page - 1) * limit;

    const serviceIds = new Set(String(req.query.serviceIds || '')
      .split(',').map(v => parseInt(v, 10)).filter(Number.isFinite));
    const rows = store.tickets
      .filter(t => t.statusID === 0 && (!serviceIds.size || serviceIds.has(Number(t.serviceID))))
      .sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0)) // urgent transfers first, as they are called
      // Public endpoint: only what a screen needs
      .map(t => pick(t, ['id', 'number', 'label', 'serviceID', 'isPriority', 'createdAt']));

    res.json(paged(rows, page, limit));
  } catch (error) {
    console.error('[Display API] Error fetching waiting tickets:', error.message);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /display/tickets/all
 * Get all displaying tickets (any status)
 */
router.get('/tickets/all', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 50, 100);
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const offset = (page - 1) * limit;

    const statusID = req.query.statusID !== undefined ? parseInt(req.query.statusID) : undefined;
    const rows = store.tickets.filter(t => t.showingLabel === 1
      && (statusID === undefined || t.statusID === statusID));

    res.json(paged(rows, page, limit));
  } catch (error) {
    console.error('[Display API] Error fetching all tickets:', error.message);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /display/tickets/count
 * Get ticket counts by status (useful for counters)
 */
router.get('/tickets/count', async (req, res) => {
  try {
    // Status codes: NEW 0, ASSIGNED 1, HOLD 2, TRANSFERRED 3, CLOSED 4, CANCELLED 5
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const waiting = store.tickets.count(t => t.statusID === 0);
    const assigned = store.tickets.count(t => t.statusID === 1);
    const onHold = store.tickets.count(t => t.statusID === 2);
    // Served today = closed today
    const completed = store.tickets.count(t => t.statusID === 4 && new Date(t.updatedAt) >= startOfDay);

    res.json({
      waiting,
      assigned,
      serving: assigned, // kept for older clients
      onHold,
      completed,
      total: waiting + assigned + onHold + completed,
    });
  } catch (error) {
    console.error('[Display API] Error fetching ticket counts:', error.message);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /display/services
 * Get all services
 */
router.get('/services', async (req, res) => {
  try {
    console.log('[Display API] GET /display/services');

    res.json(store.services.all()); // sorted by serviceCode
  } catch (error) {
    console.error('[Display API] Error fetching services:', error.message);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /display/sitepreferences
 * Get site preferences (colors, branding, etc.)
 */
router.get('/sitepreferences', async (req, res) => {
  try {
    console.log('[Display API] GET /display/sitepreferences');

    // This endpoint has always answered {} (it read preferenceKey/preferenceValue, which the
    // SitePreference model does not have). Kept as is so screens behave the same; the real
    // values are served by GET /sitepreferences.
    res.json({});
  } catch (error) {
    console.error('[Display API] Error fetching site preferences:', error.message);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /display/breakingnews
 * Public endpoint returning enabled breaking news items currently valid
 */
router.get('/breakingnews', async (req, res) => {
  try {
    const items = store.breakingNews.filter(isLive(new Date()))
      .sort((a, b) => (a.order - b.order) || (new Date(a.createdAt) - new Date(b.createdAt)));
    res.json(items);
  } catch (error) {
    console.error('[Display API] Error fetching breaking news:', error.message);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /display/emergencyinfo
 * Get active emergency information for display screens
 */
router.get('/emergencyinfo', async (req, res) => {
  try {
    const items = store.emergencyInfo.filter(isLive(new Date()))
      .sort((a, b) => (b.priority - a.priority) || (new Date(b.createdAt) - new Date(a.createdAt)));
    res.json(items);
  } catch (error) {
    console.error('[Display API] Error fetching emergency info:', error.message);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /display/health
 * Health check endpoint for display screens
 */
router.get('/health', (req, res) => {
  const { name, version, build } = require('../helpers/buildInfo').buildInfo();
  const config = require('../config');
  // stressTest: the BlitQS Stress Test app only runs against a server in this mode (own throw-away database)
  res.json({ status: 'ok', timestamp: new Date().toISOString(), demo: config.demo.enabled, stressTest: config.stressTest, name, version, build });
});

module.exports = router;
