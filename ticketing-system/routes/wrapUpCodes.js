/**
 * Wrap-up codes: what was done for the customer, chosen by the agent when closing a ticket.
 * Three levels: N1 category › N2 subcategory › N3 detail. Empty levels are stored as 'NA'
 * (the columns are NOT NULL), and sent back as 'NA' too (AgentCaller hides them).
 *
 * GET    /wrapUpCodes                 all codes (agents use the active ones)
 * GET    /wrapUpCodes?withUsage=1     + usedCount: number of tickets that have the code
 * GET    /wrapUpCodes/:id
 * POST   /wrapUpCodes                 (admin) { N1, N2?, N3?, isActive? }  id is given by the server
 * PUT    /wrapUpCodes/:id             (admin) { N1?, N2?, N3?, isActive? }
 * DELETE /wrapUpCodes/:id             (admin) refused once the code is on a ticket: disable it instead
 */
const express = require('express');
const router = express.Router();
const db = require('../models');
const WrapUpCode = db.WrapUpCode;
const store = require('../helpers/memoryStore'); // reads from memory, refreshed on every write
const { adminAuth } = require('../middleware/auth');
const { cell, parseBool, positiveInt, lineOf, applyRow, importHandler } = require('../helpers/importCommon');

const EMPTY = 'NA';
const MAX_LENGTH = 100;
const LEVELS = { N1: 'Category', N2: 'Subcategory', N3: 'Detail' };

/** '' / null / 'NA' -> 'NA'; otherwise trimmed text. */
const level = (v) => {
    const s = String(v ?? '').trim();
    return s === '' || s.toUpperCase() === EMPTY ? EMPTY : s;
};
const sameText = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const label = (c) => [c.N1, c.N2, c.N3].filter(v => v && v !== EMPTY).join(' › ');

/**
 * Checked values from a request body, merged over `current` (PUT). Returns { values } or { error }.
 */
function readBody(body, current = null) {
    const merged = {};
    for (const key of Object.keys(LEVELS)) {
        const given = body[key] !== undefined;
        merged[key] = given ? level(body[key]) : (current ? current[key] : EMPTY);
        if (merged[key] !== EMPTY && merged[key].length > MAX_LENGTH) {
            return { error: `${LEVELS[key]} is too long (${MAX_LENGTH} characters max)` };
        }
    }
    if (merged.N1 === EMPTY) return { error: 'The category is required' };
    if (merged.N2 === EMPTY && merged.N3 !== EMPTY) return { error: 'A detail needs a subcategory' };

    const duplicate = store.wrapUpCodes.find(c =>
        (!current || Number(c.id) !== Number(current.id))
        && ['N1', 'N2', 'N3'].every(k => sameText(level(c[k]), merged[k])));
    if (duplicate) return { error: `"${label(merged)}" already exists (code #${duplicate.id})` };

    const values = { N1: merged.N1, N2: merged.N2, N3: merged.N3 };
    if (body.isActive !== undefined) values.isActive = Boolean(body.isActive);
    return { values };
}

/** { wrapUpCodeID: number of tickets } */
async function usageCounts() {
    const rows = await db.TicketWrapUpCode.findAll({
        attributes: ['wrapUpCodeID', [db.sequelize.fn('COUNT', db.sequelize.col('ticketID')), 'count']],
        group: ['wrapUpCodeID'],
        raw: true
    });
    return Object.fromEntries(rows.map(r => [Number(r.wrapUpCodeID), Number(r.count)]));
}

router.get('/', async (req, res) => {
    try {
        const codes = store.wrapUpCodes.all();
        if (!req.query.withUsage) return res.json(codes);
        const counts = await usageCounts();
        res.json(codes.map(c => ({ ...c, usedCount: counts[Number(c.id)] || 0 })));
    } catch (err) {
        console.error('Error fetching wrap-up codes:', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/:id(\\d+)', async (req, res) => {
    try {
        const code = store.wrapUpCodes.get(req.params.id);
        if (!code) return res.status(404).json({ error: 'Wrap-up code not found' });
        res.json(code);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/', adminAuth, async (req, res) => {
    try {
        const { values, error } = readBody(req.body || {});
        if (error) return res.status(400).json({ error });
        // The id column has no auto-increment
        const maxId = (await WrapUpCode.max('id')) || 0;
        const created = await WrapUpCode.create({ id: maxId + 1, isActive: true, ...values });
        res.status(201).json(created.toJSON());
    } catch (err) {
        console.error('Error creating wrap-up code:', err);
        res.status(400).json({ error: err.message });
    }
});

router.put('/:id(\\d+)', adminAuth, async (req, res) => {
    try {
        const code = await WrapUpCode.findByPk(req.params.id);
        if (!code) return res.status(404).json({ error: 'Wrap-up code not found' });
        const { values, error } = readBody(req.body || {}, code.toJSON());
        if (error) return res.status(400).json({ error });
        await code.update(values);
        res.json(code.toJSON());
    } catch (err) {
        console.error('Error updating wrap-up code:', err);
        res.status(400).json({ error: err.message });
    }
});

router.delete('/:id(\\d+)', adminAuth, async (req, res) => {
    try {
        const code = await WrapUpCode.findByPk(req.params.id);
        if (!code) return res.status(404).json({ error: 'Wrap-up code not found' });
        const used = await db.TicketWrapUpCode.count({ where: { wrapUpCodeID: code.id } });
        if (used > 0) {
            return res.status(400).json({
                error: `"${label(code)}" is on ${used} ticket(s) and cannot be deleted. Disable it instead: agents will no longer see it.`,
                usedCount: used
            });
        }
        await code.destroy();
        res.status(204).send();
    } catch (err) {
        console.error('Error deleting wrap-up code:', err);
        res.status(400).json({ error: err.message });
    }
});

/*
 * CSV import (admin): POST /wrapUpCodes/import { rows, dryRun } (helpers/importCommon.js).
 * Columns: id; category; subcategory; detail; active
 * - id of an existing code -> update it; empty id -> update the code with the same three
 *   levels (only `active` can change), else create; a new id -> create with that id.
 * - active: yes / no (empty = yes).
 */
const tripleKey = (v) => ['N1', 'N2', 'N3'].map(k => level(v[k]).toLowerCase()).join('\u0001');

function planImport(rows) {
    const seen = new Map();
    return rows.map((row, i) => {
        const r = { row: lineOf(i), action: 'create' };
        const levels = {
            N1: cell(row, 'category', 'categorie', 'n1'),
            N2: cell(row, 'subcategory', 'sous_categorie', 'souscategorie', 'n2'),
            N3: cell(row, 'detail', 'n3'),
        };
        r.label = label({ N1: level(levels.N1), N2: level(levels.N2), N3: level(levels.N3) });
        const idRaw = cell(row, 'id', 'code');
        const id = idRaw ? positiveInt(idRaw) : null;
        if (idRaw && !id) return { ...r, error: 'The id must be a positive whole number' };
        const isActive = parseBool(cell(row, 'active', 'actif', 'is_active', 'status'), true);
        if (isActive === undefined) return { ...r, error: 'active must be yes or no' };

        let current = id ? store.wrapUpCodes.get(id) : null;
        if (!current && !id) current = store.wrapUpCodes.find(c => tripleKey(c) === tripleKey(levels));
        const { values, error } = readBody({ ...levels, isActive }, current);
        if (error) return { ...r, error };

        const key = tripleKey(values);
        if (seen.has(key)) return { ...r, error: `Same code as line ${seen.get(key)}` };
        const target = current ? `#${current.id}` : id ? `#${id}` : null;
        if (target && seen.has(target)) return { ...r, error: `Code ${target} is already changed on line ${seen.get(target)}` };
        seen.set(key, r.row);
        if (target) seen.set(target, r.row);
        if (current) return { ...r, action: 'update', id: current.id, values };
        return { ...r, id, values };
    });
}

async function applyImport(results) {
    // Creations with a given id first, so automatic ids never take them
    const ordered = [...results].sort((a, b) => Number(!(a.action === 'create' && a.id)) - Number(!(b.action === 'create' && b.id)));
    for (const r of ordered) {
        await applyRow(r, async () => {
            if (r.action === 'update') {
                await WrapUpCode.update(r.values, { where: { id: r.id } });
            } else {
                const id = r.id || ((await WrapUpCode.max('id')) || 0) + 1; // the id column has no auto-increment
                await WrapUpCode.create({ id, isActive: true, ...r.values });
                r.id = id;
            }
        });
    }
}

router.post('/import', adminAuth, importHandler({ plan: planImport, apply: applyImport }));

module.exports = router;
module.exports.readBody = readBody;
module.exports.planImport = planImport;
