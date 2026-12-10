/**
 * Counters (guichets): free-text names such as "Caisse 05" or "Urgent 001".
 * Admins create / rename / deactivate / delete them; agents choose the counter they work at
 * (PUT /agents/:id/counter).
 *
 * GET    /counters            (auth)   all counters, with the agents currently working there
 *        ?active=1                       only active counters
 * POST   /counters            (admin)  { name, screenID?, isActive? }   screenID: screens that show its
 *                                       calls, "1,3" or [1, 3]; null = all screens
 * PUT    /counters/:id        (admin)  { name?, screenID?, isActive? }  renaming or moving to another
 *                                       screen updates the agents at it
 * DELETE /counters/:id        (admin)  agents working there are released (no counter)
 */
const express = require('express');
const db = require('../models');
const store = require('../helpers/memoryStore'); // reads from memory, refreshed on every write
const { auth, adminAuth } = require('../middleware/auth');
const { screenList, firstScreen } = require('../helpers/screens');

const router = express.Router();
const Counter = db.Counter;
const Agent = db.Agent;

const MAX_NAME = 50;

function cleanName(name) {
    return typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
}

/** Screens of a counter, "1,3" (null = all screens); undefined = not given. */
const cleanScreen = (screenID) => screenList(screenID);

/** Case-insensitive name check (MySQL collations are usually case-insensitive already). */
async function nameTaken(name, exceptId) {
    const lower = name.toLowerCase();
    return !!store.counters.find(c => String(c.name).toLowerCase() === lower
        && !(exceptId && Number(c.id) === Number(exceptId)));
}

/** Counters with the agents currently assigned to each. */
async function listCounters({ activeOnly = false } = {}) {
    const counters = store.counters.filter(c => !activeOnly || c.isActive);
    const agents = store.agents.filter(a => a.counterID !== null && a.counterID !== undefined);
    return counters
        .map(c => ({
            ...c,
            isActive: !!c.isActive,
            agents: agents.filter(a => a.counterID === c.id).map(a => ({ agentID: a.agentID, agentName: a.agentName })),
        }))
        // Natural order: "Caisse 2" before "Caisse 10"
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

/** Remove every agent from a counter. Returns how many were released. */
async function releaseAgents(counterId) {
    const [count] = await Agent.update({ counterID: null, agentCounter: 'none' }, { where: { counterID: counterId } });
    return count;
}

router.get('/', auth, async (req, res) => {
    try {
        const activeOnly = req.query.active === '1' || req.query.active === 'true';
        res.json(await listCounters({ activeOnly }));
    } catch (err) {
        console.error('Failed to list counters:', err);
        res.status(500).json({ error: 'Failed to list counters' });
    }
});

router.post('/', adminAuth, async (req, res) => {
    try {
        const name = cleanName(req.body.name);
        if (!name) return res.status(400).json({ error: 'Counter name is required' });
        if (name.length > MAX_NAME) return res.status(400).json({ error: `Counter name is limited to ${MAX_NAME} characters` });
        if (name.toLowerCase() === 'none') return res.status(400).json({ error: '"none" is reserved' });
        if (await nameTaken(name)) return res.status(409).json({ error: `A counter named "${name}" already exists` });

        const counter = await Counter.create({
            name,
            screenID: cleanScreen(req.body.screenID) ?? null,
            isActive: req.body.isActive !== false,
        });
        res.status(201).json({ ...counter.get({ plain: true }), agents: [] });
    } catch (err) {
        console.error('Failed to create counter:', err);
        res.status(500).json({ error: 'Failed to create counter' });
    }
});

router.put('/:id(\\d+)', adminAuth, async (req, res) => {
    try {
        const counter = await Counter.findByPk(req.params.id);
        if (!counter) return res.status(404).json({ error: 'Counter not found' });

        let released = 0;
        if (req.body.name !== undefined) {
            const name = cleanName(req.body.name);
            if (!name) return res.status(400).json({ error: 'Counter name is required' });
            if (name.length > MAX_NAME) return res.status(400).json({ error: `Counter name is limited to ${MAX_NAME} characters` });
            if (name.toLowerCase() === 'none') return res.status(400).json({ error: '"none" is reserved' });
            if (await nameTaken(name, counter.id)) return res.status(409).json({ error: `A counter named "${name}" already exists` });
            if (name !== counter.name) {
                counter.name = name;
                // Agents keep a copy of the name (used on tickets and the display)
                await Agent.update({ agentCounter: name }, { where: { counterID: counter.id } });
            }
        }
        const screenID = cleanScreen(req.body.screenID);
        if (screenID !== undefined && screenID !== counter.screenID) {
            counter.screenID = screenID;
            // Agents at this counter: their first screen (calls themselves use the counter's list)
            await Agent.update({ screenID: firstScreen(screenID) }, { where: { counterID: counter.id } });
        }
        if (req.body.isActive !== undefined) {
            counter.isActive = !!req.body.isActive;
            if (!counter.isActive) released = await releaseAgents(counter.id);
        }
        await counter.save();

        const [full] = (await listCounters()).filter(c => c.id === counter.id);
        res.json({ ...full, released });
    } catch (err) {
        console.error('Failed to update counter:', err);
        res.status(500).json({ error: 'Failed to update counter' });
    }
});

router.delete('/:id(\\d+)', adminAuth, async (req, res) => {
    try {
        const counter = await Counter.findByPk(req.params.id);
        if (!counter) return res.status(404).json({ error: 'Counter not found' });
        const released = await releaseAgents(counter.id);
        // Remove it from the agents' allowed counters (a list may become empty: no counter allowed)
        for (const a of store.agents.filter(a => Array.isArray(a.allowedCounters) && a.allowedCounters.includes(counter.id))) {
            await Agent.update({ allowedCounters: a.allowedCounters.filter(id => id !== counter.id) }, { where: { agentID: a.agentID } });
        }
        await counter.destroy();
        res.json({ success: true, released });
    } catch (err) {
        console.error('Failed to delete counter:', err);
        res.status(500).json({ error: 'Failed to delete counter' });
    }
});

router.listCounters = listCounters;
module.exports = router;
