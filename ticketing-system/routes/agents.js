const express = require('express');
const router = express.Router();
const db = require('../models');
const Agent = db.Agent;
const Counter = db.Counter;
const { listCounters } = require('./counters');
const store = require('../helpers/memoryStore'); // reads from memory, refreshed on every write
const { firstScreen } = require('../helpers/screens');
const bcrypt = require('bcryptjs');
const moment = require('moment'); // Import moment
const { auth, adminAuth } = require('../middleware/auth');
const { cell, splitList, positiveInt, lineOf, applyRow, importHandler } = require('../helpers/importCommon');

// Never send password hashes to clients
const toSafeAgent = (agent) => {
    const safe = agent.get({ plain: true });
    delete safe.password;
    return safe;
};



/**
 * allowedCounters from a request body: null (all counters) or a non-empty list of existing
 * counter ids. Returns { value } or { error }.
 */
function parseAllowedCounters(raw) {
    if (raw === undefined) return { value: undefined };
    if (raw === null || raw === 'all' || raw === '') return { value: null };
    if (!Array.isArray(raw)) return { error: 'allowedCounters must be a list of counter ids, or null for all counters' };
    const ids = [...new Set(raw.map(Number))].filter(id => Number.isInteger(id) && store.counters.has(id));
    if (!ids.length) return { error: 'Choose at least one counter, or all counters' };
    return { value: ids.sort((a, b) => a - b) };
}

/** May this agent work at this counter? */
const counterAllowed = (agent, counterId) => {
    const allowed = agent.allowedCounters;
    return !Array.isArray(allowed) || allowed.includes(Number(counterId));
};

/** After a change of allowedCounters: leave a counter that is no longer allowed. */
function leaveForbiddenCounter(agent) {
    if (agent.counterID && !counterAllowed(agent, agent.counterID)) {
        agent.counterID = null;
        agent.agentCounter = 'none';
    }
}

// An agent chooses the counter they work at (admins may set it for anyone).
// Body: { counterID } (preferred) or { counter: "<name>" }; null / "" releases the counter.
router.put('/:id/counter', auth, async (req, res) => {
    try {
        const targetId = Number(req.params.id);
        const isAdmin = req.agent?.role === 'admin';
        if (!isAdmin && Number(req.agent?.agentID) !== targetId) {
            return res.status(403).json({ error: 'You can only change your own counter' });
        }
        const agent = await Agent.findByPk(targetId);
        if (!agent) return res.status(404).json({ error: 'Agent not found' });

        const { counterID, counter } = req.body;
        const release = (counterID === null || counterID === '') && !counter;
        if (release) {
            agent.counterID = null;
            agent.agentCounter = 'none';
            await agent.save();
            return res.json({ success: true, agentCounter: 'none', counterID: null, screenID: agent.screenID });
        }

        const counterObj = counterID !== undefined && counterID !== null && counterID !== ''
            ? store.counters.get(counterID)
            : store.counters.find(c => String(c.name).toLowerCase() === String(counter || '').trim().toLowerCase());
        if (!counterObj) return res.status(404).json({ error: 'Counter not found' });
        if (!counterObj.isActive) return res.status(400).json({ error: `Counter "${counterObj.name}" is disabled` });
        if (!counterAllowed(agent, counterObj.id)) {
            return res.status(403).json({ error: `${agent.agentName} is not allowed at "${counterObj.name}"` });
        }

        agent.agentCounter = counterObj.name;
        agent.counterID = counterObj.id;
        // Calls go to the counter's screens (tickets read them from the counter); keep the first here
        agent.screenID = firstScreen(counterObj.screenID);
        await agent.save();

        const others = store.agents
            .filter(a => a.counterID === counterObj.id && a.agentID !== agent.agentID)
            .map(a => ({ agentID: a.agentID, agentName: a.agentName }));
        res.json({ success: true, agentCounter: agent.agentCounter, counterID: agent.counterID, screenID: agent.screenID, sharedWith: others });
    } catch (err) {
        console.error('Failed to update agent counter:', err);
        res.status(500).json({ error: 'Failed to update agent counter' });
    }
});

/* AGENT USAGE

Register a New Agent
curl -X POST http://localhost:3000/agents/register -H "Content-Type: application/json" -d '{"agentName":"John Doe","password":"password123","serviceCodeList":[1,2,3],"priorityServiceCodeList":[4,5]}'

Update an Agent's Details
curl -X PUT http://localhost:3000/agents/update/1 -H "Content-Type: application/json" -d '{"agentName":"Jane Doe","password":"newpassword123","serviceCodeList":[1,2,3],"priorityServiceCodeList":[4,5]}'

Sign in: POST /auth/login (see routes/auth.js)

Update an Agent's Service List
curl -X PUT http://localhost:3000/agents/1/updateServiceList -H "Content-Type: application/json" -d '{"serviceCodeList":[1,2,3]}'

Update an Agent's Priority Service List
curl -X PUT http://localhost:3000/agents/1/updateServiceList -H "Content-Type: application/json" -d '{"priorityServiceCodeList":[4,5]}'

Update Both Service Lists
curl -X PUT http://localhost:3000/agents/1/updateServiceList -H "Content-Type: application/json" -d '{"serviceCodeList":[1,2,3],"priorityServiceCodeList":[4,5]}'

Get a Ticket for an Agent Based on Priority and Regular Service Lists
curl -X POST http://localhost:3000/tickets/ticketForMe -H "Content-Type: application/json" -d '


*/

// Register a new agent (admin only)
router.post('/register', adminAuth, async (req, res) => {
    try {
        // Validate required fields
        const { agentName, password } = req.body;
        if (!agentName || !password) {
            return res.status(400).send({ error: 'agentName and password are required' });
        }

        // Apply defaults for optional fields to avoid DB NOT NULL errors
        const {
            serviceCodeList = [],
            priorityServiceCodeList = [],
            screenID = 0,
            agentCounter = 'none',
            counterID = null,
            role = 'agent',
            roleId = 2,
            allowedCounters: allowedRaw,
            ...rest
        } = req.body;
        const allowed = parseAllowedCounters(allowedRaw);
        if (allowed.error) return res.status(400).send({ error: allowed.error });
        if (counterID && Array.isArray(allowed.value) && !allowed.value.includes(Number(counterID))) {
            return res.status(400).send({ error: 'The counter must be one of the allowed counters' });
        }

        let agent = await Agent.findOne({ where: { agentName } });
        if (agent) {
            return res.status(400).send({ error: 'Agent already exists' });
        }

        agent = await Agent.create({
            agentName,
            password,
            serviceCodeList,
            priorityServiceCodeList,
            screenID,
            agentCounter,
            counterID,
            role,
            roleId,
            allowedCounters: allowed.value ?? null,
            ...rest
        });

        // Do not send password back
        const safe = agent.get({ plain: true });
        delete safe.password;

        res.status(201).json(safe);
    } catch (err) {
        console.error('Error registering agent:', err);
        // Try to return a friendly message
        if (err.name === 'SequelizeValidationError' || err.name === 'SequelizeUniqueConstraintError') {
            return res.status(400).send({ error: err.errors ? err.errors.map(e => e.message).join('; ') : err.message });
        }
        res.status(500).send({ error: 'Failed to register agent' });
    }
});

// Update agent details (admin only)
router.put('/update/:id', adminAuth, async (req, res) => {
    try {
        const { agentName, password, serviceCodeList, priorityServiceCodeList, treatPriorityAsRegular, screenID, agentCounter, counterID, role, roleId } = req.body;

        let agent = await Agent.findByPk(req.params.id);
        if (!agent) {
            return res.status(404).send('Agent not found');
        }

        if (agentName) agent.agentName = agentName;
        if (password) {
            const salt = await bcrypt.genSalt(10);
            agent.password = await bcrypt.hash(password, salt);
        }
        if (serviceCodeList) agent.serviceCodeList = serviceCodeList;
        if (priorityServiceCodeList) agent.priorityServiceCodeList = priorityServiceCodeList;
        if (treatPriorityAsRegular !== undefined) agent.treatPriorityAsRegular = treatPriorityAsRegular;
        if (screenID !== undefined) agent.screenID = screenID;
        if (agentCounter !== undefined) agent.agentCounter = agentCounter;
        if (counterID !== undefined) agent.counterID = counterID;
        if (role) agent.role = role;
        if (roleId) agent.roleId = roleId;
        const allowed = parseAllowedCounters(req.body.allowedCounters);
        if (allowed.error) return res.status(400).send({ error: allowed.error });
        if (allowed.value !== undefined) {
            agent.allowedCounters = allowed.value;
            leaveForbiddenCounter(agent);
        }

        await agent.save();
        res.send('Agent updated successfully');
    } catch (err) {
        res.status(400).send(err);
    }
});

// Fetch all agents (auth, no password hashes)
router.get('/', auth, async (req, res) => {
    try {
        res.json(store.agents.all().map(store.safeAgent));
    } catch (err) {
        res.status(500).send(err);
    }
});

// Fetch counters (auth)
router.get('/counters', auth, async (_req, res) => {
    try {
        res.json(await listCounters());
    } catch (err) {
        console.error('Failed to fetch counters:', err);
        res.status(500).json({ error: 'Failed to fetch counters' });
    }
});

// Update agent service list (admin only)
router.put('/:id/updateServiceList', adminAuth, async (req, res) => {
    try {
        const agent = await Agent.findByPk(req.params.id);
        if (!agent) {
            return res.status(404).send({
                error: 'Agent not found.'
            });
        }

        const { serviceCodeList, priorityServiceCodeList } = req.body;

        if (serviceCodeList) {
            agent.serviceCodeList = serviceCodeList;
        }

        if (priorityServiceCodeList) {
            agent.priorityServiceCodeList = priorityServiceCodeList;
        }

        await agent.save();

        res.status(200).send(toSafeAgent(agent));
    } catch (err) {
        res.status(400).send(err);
    }
});

// Fetch single agent by ID (numeric)
router.get('/:id(\\d+)', auth, async (req, res) => {
    try {
        const agent = store.agents.get(req.params.id);
        if (!agent) {
            return res.status(404).send({ error: 'Agent not found.' });
        }
        res.status(200).json(store.safeAgent(agent)); // do not leak hashed password
    } catch (err) {
        console.error('Error fetching agent:', err);
        res.status(500).send({ error: 'Failed to fetch agent.' });
    }
});

// Delete an agent (admin only)
router.delete('/:id', adminAuth, async (req, res) => {
    try {
        const agent = await Agent.findByPk(req.params.id);
        if (!agent) {
            return res.status(404).send({ error: 'Agent not found.' });
        }
        await agent.destroy();
        res.status(204).send();
    } catch (err) {
        console.error('Error deleting agent:', err);
        res.status(400).send(err);
    }
});

/** 3723000 -> "1h 2m 3s" (same format as GET /tickets/stats) */
function msToTime(duration) {
    if (!duration) return 'N/A';
    const seconds = Math.floor((duration / 1000) % 60),
        minutes = Math.floor((duration / (1000 * 60)) % 60),
        hours = Math.floor(duration / (1000 * 60 * 60));
    const parts = [];
    if (hours) parts.push(`${hours}h`);
    if (minutes) parts.push(`${minutes}m`);
    parts.push(`${seconds}s`);
    return parts.join(' ');
}

// Get performance statistics for all agents
router.get('/performance', async (req, res) => {
    try {
        const agents = store.agents.all();
        const today = moment().startOf('day').toDate();
        const tomorrow = moment(today).add(1, 'day').toDate();
        // Today's tickets are all in memory
        const closedToday = store.tickets.filter(t => t.statusID === 4 && t.agentID != null
            && new Date(t.createdAt) >= today && new Date(t.createdAt) < tomorrow);

        const agentPerformance = agents.map((agent) => {
            const closedTicketsWithDates = closedToday.filter(t => t.agentID === agent.agentID);
            const closedTickets = closedTicketsWithDates.length;

            let totalResolutionTime = 0;
            let validTicketCount = 0;

            closedTicketsWithDates.forEach(ticket => {
                if (ticket.createdAt && ticket.updatedAt) {
                    totalResolutionTime += new Date(ticket.updatedAt) - new Date(ticket.createdAt);
                    validTicketCount++;
                }
            });

            const averageResolutionTimeMs = validTicketCount > 0 ? totalResolutionTime / validTicketCount : 0;
            const averageResolutionTime = msToTime(averageResolutionTimeMs);

            return {
                agentName: agent.agentName,
                agentID: agent.agentID,
                closedTickets,
                averageResolutionTime,
                averageResolutionTimeMs: averageResolutionTimeMs
            };
        });

        res.status(200).send(agentPerformance);
    } catch (err) {
        console.error('Error:', err);
        res.status(500).send({ error: 'An error occurred' });
    }
});

// Return authenticated agent profile
router.get('/me', auth, async (req, res) => {
    try {
        const agentID = req.agent && req.agent.agentID;
        if (!agentID) return res.status(401).send({ error: 'Unauthorized' });
        const agent = store.agents.get(agentID);
        if (!agent) return res.status(404).send({ error: 'Agent not found' });
        res.json(store.safeAgent(agent));
    } catch (err) {
        console.error('Error fetching agent profile:', err);
        res.status(500).send({ error: 'Failed to fetch agent' });
    }
});

/*
 * CSV import (admin): POST /agents/import { rows, dryRun } (helpers/importCommon.js).
 * Columns: name; password; role; services; priority_services; allowed_counters
 * - name: an existing agent (case-insensitive) -> update; else a new agent.
 * - password: required for a new agent (4 characters min); empty for an existing agent = unchanged.
 * - role: agent (default) | admin.
 * - services / priority_services: service codes separated by commas.
 * - allowed_counters: empty or "all" = every counter; else counter names or ids separated by commas.
 */
const PASSWORD_MIN = 4;
const ROLES = { agent: 'agent', admin: 'admin', administrator: 'admin', administrateur: 'admin' };

function parseServiceCodes(value, column) {
    const codes = [];
    for (const item of splitList(value)) {
        const code = positiveInt(item);
        if (!code || !store.services.get(code)) return { error: `${column}: unknown service code "${item}"` };
        if (!codes.includes(code)) codes.push(code);
    }
    return { codes };
}

function parseCounterList(value) {
    const v = String(value ?? '').trim();
    if (!v || ['all', 'tous', 'toutes', '*'].includes(v.toLowerCase())) return { ids: null };
    const ids = [];
    for (const item of splitList(v)) {
        const counter = store.counters.find(c => String(c.name).trim().toLowerCase() === item.toLowerCase())
            || (positiveInt(item) ? store.counters.get(Number(item)) : null);
        if (!counter) return { error: `allowed_counters: unknown counter "${item}"` };
        if (!ids.includes(counter.id)) ids.push(counter.id);
    }
    return { ids: ids.sort((a, b) => a - b) };
}

function planImport(rows, req) {
    const seen = new Map();
    return rows.map((row, i) => {
        const name = cell(row, 'name', 'agent_name', 'agentname', 'nom', 'login', 'username');
        const r = { row: lineOf(i), action: 'create', label: name };
        if (!name) return { ...r, error: 'The name is required' };
        if (name.length > 255) return { ...r, error: 'The name is too long (255 characters max)' };
        const key = name.toLowerCase();
        if (seen.has(key)) return { ...r, error: `Same agent as line ${seen.get(key)}` };
        seen.set(key, r.row);

        const current = store.agents.find(a => String(a.agentName).trim().toLowerCase() === key);
        const password = cell(row, 'password', 'mot_de_passe', 'motdepasse');
        if (!current && !password) return { ...r, error: 'A password is required for a new agent' };
        if (password && password.length < PASSWORD_MIN) return { ...r, error: `The password must have at least ${PASSWORD_MIN} characters` };

        const role = ROLES[(cell(row, 'role') || 'agent').toLowerCase()];
        if (!role) return { ...r, error: 'role must be agent or admin' };
        if (current && req?.agent && Number(current.agentID) === Number(req.agent.agentID) && role !== 'admin') {
            return { ...r, error: 'You cannot remove your own admin role' };
        }
        const services = parseServiceCodes(cell(row, 'services', 'service_codes', 'regular_services'), 'services');
        if (services.error) return { ...r, error: services.error };
        const priority = parseServiceCodes(cell(row, 'priority_services', 'priority', 'services_prioritaires'), 'priority_services');
        if (priority.error) return { ...r, error: priority.error };
        const counters = parseCounterList(cell(row, 'allowed_counters', 'counters', 'guichets'));
        if (counters.error) return { ...r, error: counters.error };

        const values = {
            agentName: current ? current.agentName : name,
            role,
            roleId: role === 'admin' ? 1 : 2,
            serviceCodeList: services.codes,
            priorityServiceCodeList: priority.codes,
            allowedCounters: counters.ids,
        };
        return { ...r, action: current ? 'update' : 'create', id: current?.agentID, values, password };
    });
}

async function applyImport(results) {
    for (const r of results) {
        await applyRow(r, async () => {
            if (r.action === 'create') {
                const created = await Agent.create({
                    ...r.values, password: r.password, screenID: 0, agentCounter: 'none', counterID: null,
                });
                r.id = created.agentID;
                return;
            }
            const agent = await Agent.findByPk(r.id);
            if (!agent) throw new Error('agent not found');
            Object.assign(agent, r.values);
            if (r.password) agent.password = await bcrypt.hash(r.password, await bcrypt.genSalt(10));
            leaveForbiddenCounter(agent);
            await agent.save();
        });
    }
}

router.post('/import', adminAuth, importHandler({ plan: planImport, apply: applyImport }));

module.exports = router;
module.exports.planImport = planImport;
