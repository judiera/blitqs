const express = require('express');
const router = express.Router();
const db = require('../models');
const BreakingNews = db.BreakingNews;
const store = require('../helpers/memoryStore'); // reads from memory, refreshed on every write
const adminAuth = require('./auth').adminAuth;

// Store connected SSE clients with metadata
const sseClients = new Map(); // Map<response, {connectedAt, lastHeartbeat}>

// Helper to broadcast update to all connected clients
function broadcastUpdate() {
  const message = `data: {"type":"breaking-news-update","timestamp":${Date.now()}}\n\n`;
  const deadClients = [];
  
  sseClients.forEach((metadata, res) => {
    try {
      res.write(message);
      metadata.lastHeartbeat = Date.now();
    } catch (err) {
      console.error('[BreakingNews SSE] Failed to write to client:', err.message);
      deadClients.push(res);
    }
  });
  
  // Clean up dead connections
  deadClients.forEach(res => sseClients.delete(res));
}

// Clean up stale connections
setInterval(() => {
  const now = Date.now();
  const staleTimeout = 120000; // 2 minutes
  const staleClients = [];
  
  sseClients.forEach((metadata, res) => {
    if (now - metadata.lastHeartbeat > staleTimeout) {
      console.log('[BreakingNews SSE] Removing stale connection');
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

// List breaking news items (optional filter by enabled)
router.get('/', async (req, res) => {
  try {
    let wanted;
    if (req.query.enabled !== undefined) {
      const val = String(req.query.enabled).toLowerCase();
      wanted = val === 'true' || val === '1';
    }
    const items = store.breakingNews
      .filter(i => wanted === undefined || !!i.enabled === wanted)
      .sort((a, b) => (a.order - b.order) || (new Date(a.createdAt) - new Date(b.createdAt)));
    res.json(items);
  } catch (err) {
    console.error('Error fetching breaking news:', err);
    res.status(500).json({ error: 'Failed to fetch breaking news' });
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
  
  console.log(`[BreakingNews SSE] Client connected. Total: ${sseClients.size}`);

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
      console.error('[BreakingNews SSE] Keepalive failed:', err.message);
      clearInterval(keepaliveInterval);
      sseClients.delete(res);
    }
  }, 30000);

  // Handle client disconnect
  req.on('close', () => {
    clearInterval(keepaliveInterval);
    sseClients.delete(res);
    console.log(`[BreakingNews SSE] Client disconnected. Total: ${sseClients.size}`);
  });
  
  req.on('error', (err) => {
    console.error('[BreakingNews SSE] Connection error:', err.message);
    clearInterval(keepaliveInterval);
    sseClients.delete(res);
  });
});

// Manual broadcast endpoint (admin only) - trigger all widgets to refresh
router.post('/broadcast', adminAuth, (req, res) => {
  try {
    broadcastUpdate();
    res.json({ message: 'Broadcast sent to all connected widgets', clientCount: sseClients.size });
  } catch (err) {
    console.error('Error broadcasting:', err);
    res.status(500).json({ error: 'Failed to broadcast update' });
  }
});

// Create breaking news (admin only)
router.post('/', adminAuth, async (req, res) => {
  try {
    const payload = {
      title: req.body.title,
      content: req.body.content,
      language: req.body.language ?? 'en',
      displayDurationSec: req.body.displayDurationSec ?? 8,
      enabled: req.body.enabled ?? true,
      startAt: req.body.startAt ?? null,
      endAt: req.body.endAt ?? null,
      order: req.body.order ?? 0,
    };

    if (!payload.title || !payload.content) {
      return res.status(400).json({ error: 'title and content are required' });
    }

    const created = await BreakingNews.create(payload);
    
    // Broadcast update to all connected widgets
    broadcastUpdate();
    
    res.status(201).json(created);
  } catch (err) {
    console.error('Error creating breaking news:', err);
    res.status(500).json({ error: 'Failed to create breaking news' });
  }
});

// Update breaking news (admin only)
router.put('/:id', adminAuth, async (req, res) => {
  try {
    const item = await BreakingNews.findByPk(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });

    item.title = req.body.title !== undefined ? req.body.title : item.title;
    item.content = req.body.content !== undefined ? req.body.content : item.content;
    item.language = req.body.language !== undefined ? req.body.language : item.language;
    item.displayDurationSec = req.body.displayDurationSec !== undefined ? req.body.displayDurationSec : item.displayDurationSec;
    item.enabled = req.body.enabled !== undefined ? req.body.enabled : item.enabled;
    item.startAt = req.body.startAt !== undefined ? req.body.startAt : item.startAt;
    item.endAt = req.body.endAt !== undefined ? req.body.endAt : item.endAt;
    item.order = req.body.order !== undefined ? req.body.order : item.order;

    await item.save();
    
    // Broadcast update to all connected widgets
    broadcastUpdate();
    
    res.json(item);
  } catch (err) {
    console.error('Error updating breaking news:', err);
    res.status(500).json({ error: 'Failed to update breaking news' });
  }
});

// Delete breaking news (admin only)
router.delete('/:id', adminAuth, async (req, res) => {
  try {
    const item = await BreakingNews.findByPk(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    await item.destroy();
    
    // Broadcast update to all connected widgets
    broadcastUpdate();
    
    res.status(204).send();
  } catch (err) {
    console.error('Error deleting breaking news:', err);
    res.status(500).json({ error: 'Failed to delete breaking news' });
  }
});

module.exports = router;
