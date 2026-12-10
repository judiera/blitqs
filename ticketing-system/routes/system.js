const express = require('express');
const router = express.Router();
const net = require('net');
const { adminAuth } = require('../middleware/auth');
const config = require('../config');
const store = require('../helpers/memoryStore');

// Import SSE clients tracking from emergencyInfo
const emergencyInfoRouter = require('./emergencyInfo');
const { sseClients } = emergencyInfoRouter;

/*
 * Services are started, stopped and restarted by the BlitQS Tray app (blitqs_tray/), which
 * supervises every process on the server. The backend only reports status here:
 * if it also killed processes, the tray would see a crash and restart them.
 */
const servicePorts = {
  admin: 3001,
  touchscreen: 3003,
  screen: 3004,
  printService: 3101,
  voice: 3100
};

/** True if something accepts TCP connections on localhost:port (IPv4 or IPv6). */
const isPortListening = (port, timeoutMs = 700) => {
  const tryHost = (host) => new Promise(resolve => {
    const socket = net.connect({ port, host });
    const done = (result) => { socket.destroy(); resolve(result); };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
  return tryHost('127.0.0.1').then(ok => ok || tryHost('::1'));
};

/**
 * GET /system/status
 * Returns status of all services (running = something is listening on its port)
 */
router.get('/status', adminAuth, async (req, res) => {
  try {
    const entries = await Promise.all(
      Object.entries(servicePorts).map(async ([key, port]) => [key, { running: await isPortListening(port), port }])
    );
    res.json({ backend: { running: true, port: config.port }, ...Object.fromEntries(entries) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /system/connected-screens
 * Returns list of connected display screens (via SSE heartbeat)
 */
router.get('/connected-screens', adminAuth, (req, res) => {
  try {
    const screens = [];
    const now = Date.now();

    sseClients.forEach((metadata) => {
      const connectedDuration = now - metadata.connectedAt;
      screens.push({
        ip: metadata.ip || 'unknown',
        connectedAt: new Date(metadata.connectedAt).toISOString(),
        lastHeartbeat: new Date(metadata.lastHeartbeat).toISOString(),
        connectedDurationMs: connectedDuration,
        connectedDurationSec: Math.round(connectedDuration / 1000),
        status: 'online'
      });
    });

    res.json({
      totalConnected: screens.length,
      screens: screens.sort((a, b) => new Date(b.connectedAt) - new Date(a.connectedAt)),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /system/cache
 * In-memory store status: rows held per table, start of the mirrored ticket range.
 */
router.get('/cache', adminAuth, (req, res) => {
  res.json(store.stats());
});

/**
 * POST /system/cache/reload
 * Reloads everything from the database. Only needed after editing the database outside
 * the backend (SQL client, scripts); writes made through the API update memory themselves.
 */
router.post('/cache/reload', adminAuth, async (req, res) => {
  try {
    const started = Date.now();
    await store.reload();
    res.json({ reloaded: true, ms: Date.now() - started, ...store.stats() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /system/demo  { enabled: true|false, reset?: true }   (admin)
 * Demo mode on or off (helpers/demo.js): the server restarts on the demo or the real database, so every
 * session must sign in again. reset regenerates the demo data. GET /display/health tells the current mode.
 */
router.post('/demo', adminAuth, async (req, res) => {
  const enabled = req.body && req.body.enabled === true;
  const reset = !!(req.body && req.body.reset);
  if (enabled === config.demo.enabled && !reset) {
    return res.json({ demo: enabled, restarting: false });
  }
  try {
    await require('../helpers/demo').setDemoMode(enabled, { reset: enabled && reset });
    res.status(202).json({ demo: enabled, restarting: true });
  } catch (err) {
    console.error('[demo] Switch failed:', err.message);
    res.status(err.status || 500).json({ error: err.message });
  }
});

module.exports = router;
