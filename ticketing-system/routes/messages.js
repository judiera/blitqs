const express = require('express');
const router = express.Router();
const authRouter = require('./auth');
const auth = authRouter.auth;

// In-memory message store: agentID -> array of messages
const agentMessages = new Map();

// Broadcast a message to all agents
router.post('/broadcast', auth, async (req, res) => {
    try {
        const { message } = req.body;
        const fromAgentID = req.agent?.agentID;
        const fromAgentName = req.agent?.agentName || 'Unknown';

        if (!message) {
            return res.status(400).json({ error: 'message is required' });
        }

        if (!fromAgentID) {
            return res.status(401).json({ error: 'Unauthorized' });
        }

        const messageObj = {
            id: Date.now() + Math.random(), // simple unique ID
            fromAgentID,
            fromAgentName,
            message: message.trim(),
            timestamp: new Date().toISOString(),
            type: 'broadcast'
        };

        // Add to all agents' inboxes (broadcast)
        for (const [agentID, messages] of agentMessages.entries()) {
            messages.push(messageObj);
        }

        // Also add to any future agent who logs in (keep in a broadcast list)
        if (!agentMessages.has('__broadcasts__')) {
            agentMessages.set('__broadcasts__', []);
        }
        agentMessages.get('__broadcasts__').push(messageObj);

        res.status(200).json({ success: true, message: 'Message broadcasted to all agents' });
    } catch (err) {
        console.error('Error broadcasting message:', err);
        res.status(500).json({ error: err.message });
    }
});

// Get messages for the authenticated agent
router.get('/inbox', auth, async (req, res) => {
    try {
        const agentID = req.agent?.agentID;
        if (!agentID) {
            return res.status(401).json({ error: 'Unauthorized' });
        }

        // Initialize inbox if not exists
        if (!agentMessages.has(agentID)) {
            agentMessages.set(agentID, []);
            // Add any existing broadcasts
            const broadcasts = agentMessages.get('__broadcasts__') || [];
            agentMessages.get(agentID).push(...broadcasts);
        }

        const messages = agentMessages.get(agentID) || [];
        res.status(200).json({ messages });
    } catch (err) {
        console.error('Error fetching messages:', err);
        res.status(500).json({ error: err.message });
    }
});

// Clear/delete a specific message
router.delete('/:messageId', auth, async (req, res) => {
    try {
        const agentID = req.agent?.agentID;
        const messageId = parseFloat(req.params.messageId);

        if (!agentID) {
            return res.status(401).json({ error: 'Unauthorized' });
        }

        const messages = agentMessages.get(agentID) || [];
        const filtered = messages.filter(m => m.id !== messageId);
        agentMessages.set(agentID, filtered);

        res.status(200).json({ success: true });
    } catch (err) {
        console.error('Error deleting message:', err);
        res.status(500).json({ error: err.message });
    }
});

// Clear all messages for authenticated agent
router.delete('/', auth, async (req, res) => {
    try {
        const agentID = req.agent?.agentID;
        if (!agentID) {
            return res.status(401).json({ error: 'Unauthorized' });
        }

        agentMessages.set(agentID, []);
        res.status(200).json({ success: true });
    } catch (err) {
        console.error('Error clearing messages:', err);
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
