const express = require('express');
const router = express.Router();
const db = require('../models');
const EmergencyInfo = db.EmergencyInfo;
const store = require('../helpers/memoryStore'); // reads from memory, refreshed on every write
const adminAuth = require('./auth').adminAuth;

// Store connected SSE clients for emergency info with metadata
const sseClients = new Map(); // Map<response, {connectedAt, lastHeartbeat}>

// Helper to broadcast emergency update to all connected clients
function broadcastEmergencyUpdate() {
  const message = `data: {"type":"emergency-info-update","timestamp":${Date.now()}}\n\n`;
  const deadClients = [];
  
  sseClients.forEach((metadata, res) => {
    try {
      res.write(message);
      metadata.lastHeartbeat = Date.now();
    } catch (err) {
      console.error('[EmergencyInfo SSE] Failed to write to client:', err.message);
      deadClients.push(res);
    }
  });
  
  // Clean up dead connections
  deadClients.forEach(res => sseClients.delete(res));
}

// Helper to broadcast a specific alert trigger
function broadcastAlertTrigger(alertId, alertData) {
  const message = `data: {"type":"emergency-alert-trigger","alertId":${alertId},"alert":${JSON.stringify(alertData)},"timestamp":${Date.now()}}\n\n`;
  const deadClients = [];
  
  sseClients.forEach((metadata, res) => {
    try {
      res.write(message);
      metadata.lastHeartbeat = Date.now();
    } catch (err) {
      console.error('[EmergencyInfo SSE] Failed to trigger alert:', err.message);
      deadClients.push(res);
    }
  });
  
  deadClients.forEach(res => sseClients.delete(res));
}

// Helper to broadcast alert dismissal
function broadcastAlertDismiss() {
  const message = `data: {"type":"emergency-alert-dismiss","timestamp":${Date.now()}}\n\n`;
  const deadClients = [];
  
  sseClients.forEach((metadata, res) => {
    try {
      res.write(message);
      metadata.lastHeartbeat = Date.now();
    } catch (err) {
      console.error('[EmergencyInfo SSE] Failed to dismiss alert:', err.message);
      deadClients.push(res);
    }
  });
  
  deadClients.forEach(res => sseClients.delete(res));
}

// Clean up stale connections (no heartbeat for 2 minutes)
setInterval(() => {
  const now = Date.now();
  const staleTimeout = 120000; // 2 minutes
  const staleClients = [];
  
  sseClients.forEach((metadata, res) => {
    if (now - metadata.lastHeartbeat > staleTimeout) {
      console.log('[EmergencyInfo SSE] Removing stale connection');
      staleClients.push(res);
    }
  });
  
  staleClients.forEach(res => {
    try {
      res.end();
    } catch (err) {
      // Ignore
    }
    sseClients.delete(res);
  });
}, 60000); // Check every minute

// List emergency info items (optional filter by enabled)
router.get('/', async (req, res) => {
  try {
    let wanted;
    if (req.query.enabled !== undefined) {
      const val = String(req.query.enabled).toLowerCase();
      wanted = val === 'true' || val === '1';
    }
    const items = store.emergencyInfo
      .filter(i => wanted === undefined || !!i.enabled === wanted)
      .sort((a, b) => (b.priority - a.priority) || (new Date(b.createdAt) - new Date(a.createdAt)));
    res.json(items);
  } catch (err) {
    console.error('Error fetching emergency info:', err);
    res.status(500).json({ error: 'Failed to fetch emergency info' });
  }
});

// SSE endpoint for real-time updates
router.get('/stream/updates', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.flushHeaders(); // Flush headers immediately

  const now = Date.now();
  
  // Send initial connection confirmation
  res.write(`:connected at ${new Date().toISOString()}\n\n`);

  // Add client to map with metadata
  sseClients.set(res, { 
    connectedAt: now, 
    lastHeartbeat: now,
    ip: req.ip || req.connection.remoteAddress
  });
  
  console.log(`[EmergencyInfo SSE] Client connected. Total: ${sseClients.size}`);

  // Send keepalive every 30 seconds
  const keepaliveInterval = setInterval(() => {
    const metadata = sseClients.get(res);
    if (!metadata) {
      clearInterval(keepaliveInterval);
      return;
    }
    
    try {
      res.write(`:keepalive\n\n`);
      metadata.lastHeartbeat = Date.now();
    } catch (err) {
      console.error('[EmergencyInfo SSE] Keepalive failed:', err.message);
      clearInterval(keepaliveInterval);
      sseClients.delete(res);
    }
  }, 30000);

  // Handle client disconnect
  req.on('close', () => {
    clearInterval(keepaliveInterval);
    sseClients.delete(res);
    console.log(`[EmergencyInfo SSE] Client disconnected. Total: ${sseClients.size}`);
  });
  
  req.on('error', (err) => {
    console.error('[EmergencyInfo SSE] Connection error:', err.message);
    clearInterval(keepaliveInterval);
    sseClients.delete(res);
  });
});

// Trigger alert - broadcast to all connected screens (admin only)
router.post('/:id/trigger', adminAuth, async (req, res) => {
  try {
    const item = await EmergencyInfo.findByPk(req.params.id);
    if (!item) return res.status(404).json({ error: 'Alert not found' });

    // Broadcast the alert trigger to all connected screens
    broadcastAlertTrigger(item.id, item.toJSON());
    
    res.json({ 
      message: 'Alert triggered successfully',
      clientCount: sseClients.size,
      alert: item 
    });
  } catch (err) {
    console.error('Error triggering emergency alert:', err);
    res.status(500).json({ error: 'Failed to trigger emergency alert' });
  }
});

// Dismiss all alerts - broadcast to all connected screens (admin only)
router.post('/dismiss', adminAuth, (req, res) => {
  try {
    broadcastAlertDismiss();
    res.json({ 
      message: 'Alert dismissal broadcast sent',
      clientCount: sseClients.size
    });
  } catch (err) {
    console.error('Error dismissing alert:', err);
    res.status(500).json({ error: 'Failed to dismiss alert' });
  }
});

// Create emergency info (admin only)
router.post('/', adminAuth, async (req, res) => {
  try {
    const payload = {
      title: req.body.title,
      messageEn: req.body.messageEn ?? '',
      messageFr: req.body.messageFr ?? '',
      messageMg: req.body.messageMg ?? '',
      color: req.body.color ?? '255,0,0,1',
      enabled: req.body.enabled ?? true,
      startAt: req.body.startAt ?? null,
      endAt: req.body.endAt ?? null,
      priority: req.body.priority ?? 0,
      blinkingIntervalMs: req.body.blinkingIntervalMs ?? 500,
    };

    if (!payload.title) {
      return res.status(400).json({ error: 'title is required' });
    }

    const created = await EmergencyInfo.create(payload);
    
    // Broadcast update to all connected widgets
    broadcastEmergencyUpdate();
    
    res.status(201).json(created);
  } catch (err) {
    console.error('Error creating emergency info:', err);
    res.status(500).json({ error: 'Failed to create emergency info' });
  }
});

// Update emergency info (admin only)
router.put('/:id', adminAuth, async (req, res) => {
  try {
    const item = await EmergencyInfo.findByPk(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });

    item.title = req.body.title !== undefined ? req.body.title : item.title;
    item.messageEn = req.body.messageEn !== undefined ? req.body.messageEn : item.messageEn;
    item.messageFr = req.body.messageFr !== undefined ? req.body.messageFr : item.messageFr;
    item.messageMg = req.body.messageMg !== undefined ? req.body.messageMg : item.messageMg;
    item.color = req.body.color !== undefined ? req.body.color : item.color;
    item.enabled = req.body.enabled !== undefined ? req.body.enabled : item.enabled;
    item.startAt = req.body.startAt !== undefined ? req.body.startAt : item.startAt;
    item.endAt = req.body.endAt !== undefined ? req.body.endAt : item.endAt;
    item.priority = req.body.priority !== undefined ? req.body.priority : item.priority;
    item.blinkingIntervalMs = req.body.blinkingIntervalMs !== undefined ? req.body.blinkingIntervalMs : item.blinkingIntervalMs;

    await item.save();
    
    // Broadcast update to all connected widgets
    broadcastEmergencyUpdate();
    
    res.json(item);
  } catch (err) {
    console.error('Error updating emergency info:', err);
    res.status(500).json({ error: 'Failed to update emergency info' });
  }
});

// Delete emergency info (admin only)
router.delete('/:id', adminAuth, async (req, res) => {
  try {
    const item = await EmergencyInfo.findByPk(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    await item.destroy();
    
    // Broadcast update to all connected widgets
    broadcastEmergencyUpdate();
    
    res.status(204).send();
  } catch (err) {
    console.error('Error deleting emergency info:', err);
    res.status(500).json({ error: 'Failed to delete emergency info' });
  }
});

module.exports = router;
module.exports.sseClients = sseClients;
