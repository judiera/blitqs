const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../models');
const Agent = db.Agent;
const Role = db.Role;
const { jwtSecret, jwtExpiresIn, db: dbConfig, demo } = require('../config');
const { auth, adminAuth, passwordChangeAuth } = require('../middleware/auth');

const MIN_PASSWORD_LENGTH = 6;

/** The seeded "admin" password, or the user name as password: must be replaced at sign-in. */
function isDefaultPassword(agentName, password) {
    const p = String(password || '').trim().toLowerCase();
    return p === 'admin' || p === String(agentName || '').trim().toLowerCase();
}

// Register a new agent (admin only)
router.post('/register', adminAuth, async (req, res) => {
    try {
        // Validate required fields
        const { agentName, password } = req.body;
        if (!agentName || !password) {
            return res.status(400).send({ error: 'agentName and password are required' });
        }

        // Only accept known fields (never spread the raw body into the model)
        const {
            serviceCodeList = [],
            priorityServiceCodeList = [],
            screenID = 0,
            agentCounter = 'none',
            counterID = null,
            role = 'agent',
            roleId = role === 'admin' ? 1 : 2
        } = req.body;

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
            roleId
        });

        const safe = agent.get({ plain: true });
        delete safe.password;

        res.status(201).json(safe);
    } catch (err) {
        console.error('Error registering agent (auth):', err);
        if (err.name === 'SequelizeValidationError' || err.name === 'SequelizeUniqueConstraintError') {
            return res.status(400).send({ error: err.errors ? err.errors.map(e => e.message).join('; ') : err.message });
        }
        res.status(500).send({ error: 'Failed to register agent' });
    }
});

// Update agent details (admin only)
router.put('/update/:id', adminAuth, async (req, res) => {
    try {
        const { agentName, password, serviceCodeList, priorityServiceCodeList } = req.body;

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

        await agent.save();
        res.send('Agent updated successfully');
    } catch (err) {
        res.status(400).send(err);
    }
});

// Agent login
router.post('/login', async (req, res) => {
    try {
        const { agentName, password } = req.body;

        const agent = await Agent.findOne({ where: { agentName } });
        if (!agent) {
            return res.status(400).send('Invalid credentials');
        }

        const isMatch = await bcrypt.compare(password, agent.password);
        if (!isMatch) {
            return res.status(400).send('Invalid credentials');
        }

        let roleName = agent.role;
        if (agent.roleId) {
            const role = await Role.findByPk(agent.roleId);
            if (role && role.name) roleName = role.name;
        }

        // Demo database: every password is public (shown on the start page), so none has to be changed
        const mustChangePassword = !demo.enabled && isDefaultPassword(agent.agentName, password);
        const payload = {
            agentID: agent.agentID,
            agentName: agent.agentName,
            agentCounter: agent.agentCounter,
            screenID: agent.screenID,
            serviceCodeList: agent.serviceCodeList,
            priorityServiceCodeList: agent.priorityServiceCodeList,
            role: roleName,
            db: dbConfig.name, // a session is only valid on the database it was opened on (demo or real)
            ...(mustChangePassword && { mustChangePassword: true }),
        };

        const token = jwt.sign(payload, jwtSecret, { expiresIn: mustChangePassword ? '15m' : jwtExpiresIn });
        res.json({ token, ...(mustChangePassword && { mustChangePassword: true }) });
    } catch (err) {
        res.status(400).send(err);
    }
});

// Change your own password: { currentPassword, newPassword }. Works with the restricted token given
// after a sign-in with a default password, and returns a normal token.
router.put('/password', passwordChangeAuth, async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body || {};
        const agent = await Agent.findByPk(req.agent.agentID);
        if (!agent) return res.status(404).json({ error: 'Account not found' });
        if (!currentPassword || !(await bcrypt.compare(String(currentPassword), agent.password))) {
            return res.status(400).json({ error: 'The current password is wrong' });
        }
        const next = String(newPassword || '');
        if (next.length < MIN_PASSWORD_LENGTH) {
            return res.status(400).json({ error: `The new password needs at least ${MIN_PASSWORD_LENGTH} characters` });
        }
        if (isDefaultPassword(agent.agentName, next) || next === currentPassword) {
            return res.status(400).json({ error: 'Choose a password other than the current one, "admin" or your user name' });
        }

        agent.password = await bcrypt.hash(next, await bcrypt.genSalt(10));
        await agent.save();

        const { mustChangePassword, iat, exp, ...payload } = req.agent;
        res.json({ token: jwt.sign(payload, jwtSecret, { expiresIn: jwtExpiresIn }) });
    } catch (err) {
        console.error('Password change failed:', err);
        res.status(500).json({ error: 'Password change failed' });
    }
});

// attach auth middleware to exported router so other modules can use it
router.auth = auth;
router.adminAuth = adminAuth;
router.isDefaultPassword = isDefaultPassword; // tests

// Example protected route
router.get('/protected', auth, (req, res) => {
    res.send('This is a protected route');
});

module.exports = router;
