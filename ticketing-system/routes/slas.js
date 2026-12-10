/**
 * SLA profiles (admin page "SLA"). A service uses one profile or none (no SLA for its tickets).
 *
 * GET    /slas        list, each with services: [{ serviceCode, name }] using it
 * GET    /slas/:id    one profile
 * POST   /slas        (admin) { slaName, maxWaitingTime, maxResolvingTimeRegular, maxResolvingTimePriority }
 * PUT    /slas/:id    (admin) same fields, all optional
 * DELETE /slas/:id    (admin) refused while a service uses it
 *
 * Times are whole minutes, 1 to MAX_MINUTES.
 */
const express = require('express');
const router = express.Router();
const { SLA } = require('../models');
const store = require('../helpers/memoryStore'); // reads from memory, refreshed on every write
const adminAuth = require('./auth').adminAuth;

const MAX_MINUTES = 1440; // one day
const TIME_FIELDS = {
    maxWaitingTime: 'Max waiting time',
    maxResolvingTimeRegular: 'Max handling time (regular)',
    maxResolvingTimePriority: 'Max handling time (priority)'
};

const serviceName = (s) => s.title_en || s.title_fr || s.title_mg || s.description || `Service #${s.serviceCode}`;
const servicesUsing = (slaID) => store.services
    .filter(s => s.slaID != null && Number(s.slaID) === Number(slaID))
    .map(s => ({ serviceCode: s.serviceCode, name: serviceName(s), hasChild: s.hasChild }));
const withUsage = (sla) => ({ ...sla, services: servicesUsing(sla.slaID) });

const nameTaken = (name, exceptId) => store.slas.find(s =>
    String(s.slaName).trim().toLowerCase() === name.toLowerCase() && Number(s.slaID) !== Number(exceptId));

/**
 * Checked values from a request body; `partial` (PUT) lets fields be left out.
 * Returns { values } or { error }.
 */
function readBody(body, { partial, exceptId } = {}) {
    const values = {};
    if (body.slaName !== undefined || !partial) {
        const name = String(body.slaName ?? '').trim();
        if (!name) return { error: 'The name is required' };
        if (name.length > 100) return { error: 'The name is too long (100 characters max)' };
        if (nameTaken(name, exceptId)) return { error: `An SLA named "${name}" already exists` };
        values.slaName = name;
    }
    for (const [key, label] of Object.entries(TIME_FIELDS)) {
        if (body[key] === undefined && partial) continue;
        const n = Number(body[key]);
        if (body[key] === null || body[key] === '' || !Number.isInteger(n) || n < 1 || n > MAX_MINUTES) {
            return { error: `${label} must be a whole number of minutes between 1 and ${MAX_MINUTES}` };
        }
        values[key] = n;
    }
    return { values };
}

router.get('/', async (req, res) => {
    try {
        res.json(store.slas.all().map(withUsage)); // sorted by slaID
    } catch (err) {
        console.error('Error fetching SLAs:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/:id(\\d+)', async (req, res) => {
    try {
        const sla = store.slas.get(req.params.id);
        if (!sla) return res.status(404).json({ error: 'SLA not found' });
        res.json(withUsage(sla));
    } catch (err) {
        console.error('Error fetching SLA:', err);
        res.status(500).json({ error: err.message });
    }
});

router.post('/', adminAuth, async (req, res) => {
    try {
        const { values, error } = readBody(req.body || {});
        if (error) return res.status(400).json({ error });
        const created = await SLA.create(values);
        res.status(201).json(withUsage(created.toJSON()));
    } catch (err) {
        console.error('Error creating SLA:', err);
        res.status(400).json({ error: err.message });
    }
});

router.put('/:id(\\d+)', adminAuth, async (req, res) => {
    try {
        const sla = await SLA.findByPk(req.params.id);
        if (!sla) return res.status(404).json({ error: 'SLA not found' });
        const { values, error } = readBody(req.body || {}, { partial: true, exceptId: req.params.id });
        if (error) return res.status(400).json({ error });
        await sla.update(values);
        res.json(withUsage(sla.toJSON()));
    } catch (err) {
        console.error('Error updating SLA:', err);
        res.status(400).json({ error: err.message });
    }
});

router.delete('/:id(\\d+)', adminAuth, async (req, res) => {
    try {
        const sla = await SLA.findByPk(req.params.id);
        if (!sla) return res.status(404).json({ error: 'SLA not found' });

        const users = servicesUsing(req.params.id);
        if (users.length > 0) {
            return res.status(400).json({
                error: `"${sla.slaName}" is used by ${users.length} service(s): ${users.map(s => s.name).join(', ')}. Choose another SLA (or None) for them first.`,
                services: users
            });
        }

        await sla.destroy();
        res.json({ message: 'SLA deleted' });
    } catch (err) {
        console.error('Error deleting SLA:', err);
        res.status(400).json({ error: err.message });
    }
});

module.exports = router;
module.exports.readBody = readBody;
