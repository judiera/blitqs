/**
 * Pre-printed tokens (token mode, see helpers/tokens.js).
 *
 * GET    /tokens                 (agent) every token + state: 'free' | 'inUse' | 'inactive',
 *                                and `ticket` (the open ticket of today holding it) or null
 * GET    /tokens/mode            { mode: 'ticket' | 'token', numbering, choice } (helpers/numbering.js)
 * PUT    /tokens/numbering       (admin) { choice: 'token' | 'plain' | 'global' | 'perPrefix' }
 * POST   /tokens                 (admin) { number, note?, isActive? }
 * POST   /tokens/generate        (admin) { from, to }  creates the missing numbers of the range
 * PUT    /tokens/:id             (admin) { number?, note?, isActive? }  lost token: isActive=false
 * DELETE /tokens/:id             (admin) refused while the token is in use
 *
 * The mode itself is the site preference `queueMode` (PUT /sitepreferences/queueMode).
 */
const express = require('express');
const router = express.Router();
const db = require('../models');
const Token = db.Token;
const store = require('../helpers/memoryStore'); // reads from memory, refreshed on every write
const tokens = require('../helpers/tokens');
const numbering = require('../helpers/numbering');
const { auth, adminAuth } = require('../middleware/auth');

const NOTE_MAX = 255;
const GENERATE_MAX = 5000;

/** Checked values from a request body, merged over `current` (PUT). Returns { values } or { error }. */
function readBody(body, current = null) {
    const values = {};
    if (body.number !== undefined || !current) {
        const number = tokens.parseTokenNumber(body.number);
        if (number === null) return { error: `The token number must be a whole number from 1 to ${tokens.MAX_TOKEN_NUMBER}` };
        const duplicate = store.tokens.find(t => Number(t.number) === number && (!current || Number(t.id) !== Number(current.id)));
        if (duplicate) return { error: `Token ${number} already exists` };
        if (!current || Number(current.number) !== number) values.number = number;
    }
    if (body.note !== undefined) {
        const note = String(body.note ?? '').trim();
        if (note.length > NOTE_MAX) return { error: `The note is too long (${NOTE_MAX} characters max)` };
        values.note = note || null;
    }
    if (body.isActive !== undefined) values.isActive = Boolean(body.isActive);
    return { values };
}

/** Numbers of [from, to] that are not tokens yet. Returns { numbers } or { error }. */
function missingInRange(fromValue, toValue) {
    const from = tokens.parseTokenNumber(fromValue);
    const to = tokens.parseTokenNumber(toValue);
    if (from === null || to === null) return { error: `From and to must be whole numbers from 1 to ${tokens.MAX_TOKEN_NUMBER}` };
    if (from > to) return { error: 'From must not be greater than to' };
    if (to - from + 1 > GENERATE_MAX) return { error: `At most ${GENERATE_MAX} tokens at once` };
    const existing = new Set(store.tokens.all().map(t => Number(t.number)));
    const numbers = [];
    for (let n = from; n <= to; n++) if (!existing.has(n)) numbers.push(n);
    return { numbers, skipped: to - from + 1 - numbers.length };
}

router.get('/', auth, (req, res) => {
    try {
        const inUse = tokens.openTicketsByToken();
        res.json(store.tokens.all().map(t => tokens.withState(t, inUse)));
    } catch (err) {
        console.error('Error fetching tokens:', err);
        res.status(500).json({ error: err.message });
    }
});

const modeInfo = () => ({ mode: tokens.queueMode(), numbering: numbering.ticketNumbering(), choice: numbering.numberingChoice(), allowed: numbering.allowedChoices() });

router.get('/mode', (req, res) => res.json(modeInfo()));

/**
 * PUT /tokens/numbering (admin) { choice: 'token' | 'plain' | 'global' | 'perPrefix' }
 * Sets queueMode and, for printed tickets, ticketNumbering (helpers/numbering.js). Switching to
 * tokens keeps the printed-ticket numbering for the day tickets are printed again.
 */
router.put('/numbering', adminAuth, async (req, res) => {
    try {
        const choice = String(req.body?.choice ?? '').trim();
        if (!numbering.CHOICES.includes(choice)) {
            return res.status(400).json({ error: `choice must be one of: ${numbering.CHOICES.join(', ')}` });
        }
        if (!numbering.allowedChoices().includes(choice)) {
            return res.status(403).json({ error: 'Tokens and numbers with a prefix are part of BlitQS Pro: this server numbers printed tickets 1, 2, 3', module: 'numbering' });
        }
        if (choice !== 'token') await db.SitePreference.upsert({ key: 'ticketNumbering', value: choice });
        await db.SitePreference.upsert({ key: 'queueMode', value: choice === 'token' ? 'token' : 'ticket' });
        res.json(modeInfo());
    } catch (err) {
        console.error('Error setting the numbering:', err);
        res.status(500).json({ error: err.message });
    }
});

router.post('/', adminAuth, async (req, res) => {
    try {
        const { values, error } = readBody(req.body || {});
        if (error) return res.status(400).json({ error });
        const created = await Token.create({ isActive: true, ...values });
        res.status(201).json(tokens.withState(created.toJSON()));
    } catch (err) {
        console.error('Error creating token:', err);
        res.status(400).json({ error: err.message });
    }
});

router.post('/generate', adminAuth, async (req, res) => {
    try {
        const { numbers, skipped, error } = missingInRange(req.body?.from, req.body?.to);
        if (error) return res.status(400).json({ error });
        if (numbers.length) await Token.bulkCreate(numbers.map(number => ({ number, isActive: true })));
        res.status(201).json({ created: numbers.length, skipped });
    } catch (err) {
        console.error('Error generating tokens:', err);
        res.status(400).json({ error: err.message });
    }
});

router.put('/:id(\\d+)', adminAuth, async (req, res) => {
    try {
        const token = await Token.findByPk(req.params.id);
        if (!token) return res.status(404).json({ error: 'Token not found' });
        const { values, error } = readBody(req.body || {}, token.toJSON());
        if (error) return res.status(400).json({ error });
        if (values.number !== undefined && tokens.openTicketsByToken().has(Number(token.id))) {
            return res.status(409).json({ error: `Token ${token.number} is in use: its number cannot change until the ticket is closed` });
        }
        await token.update(values);
        res.json(tokens.withState(token.toJSON()));
    } catch (err) {
        console.error('Error updating token:', err);
        res.status(400).json({ error: err.message });
    }
});

router.delete('/:id(\\d+)', adminAuth, async (req, res) => {
    try {
        const token = await Token.findByPk(req.params.id);
        if (!token) return res.status(404).json({ error: 'Token not found' });
        if (tokens.openTicketsByToken().has(Number(token.id))) {
            return res.status(409).json({ error: `Token ${token.number} is in use and cannot be deleted. Disable it instead.` });
        }
        await token.destroy();
        res.status(204).send();
    } catch (err) {
        console.error('Error deleting token:', err);
        res.status(400).json({ error: err.message });
    }
});

module.exports = router;
module.exports.readBody = readBody;
module.exports.missingInRange = missingInRange;
