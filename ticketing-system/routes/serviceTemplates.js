/**
 * Service templates (admin only). Helpers and file format: helpers/serviceTemplates.js.
 *
 *   GET    /service-templates                 { companyTypes, templates: [summary] }
 *   GET    /service-templates/current         the current services as a template tree
 *   GET    /service-templates/:id             full template
 *   GET    /service-templates/:id/file        download as a .json template file
 *   POST   /service-templates                 { name, companyType, description, services } -> new template
 *                                             (an uploaded template file is posted the same way)
 *   PUT    /service-templates/:id             change an administrator's template
 *   DELETE /service-templates/:id             delete an administrator's template
 *   POST   /service-templates/:id/apply       { mode: add|replace, skip: ["0.2"], dryRun } -> what it does
 */
const express = require('express');
const router = express.Router();
const { adminAuth } = require('../middleware/auth');
const templates = require('../helpers/serviceTemplates');

router.use(adminAuth);

const who = (req) => (req.agent && (req.agent.agentName || req.agent.name)) || '';
const fail = (res, err, fallback) => {
    if (!err.status || err.status >= 500) console.error(`[service-templates] ${fallback}:`, err);
    res.status(err.status || 500).json({ error: err.status ? err.message : `${fallback}: ${err.message}` });
};

router.get('/', (req, res) => {
    try {
        res.json({ companyTypes: templates.COMPANY_TYPES, templates: templates.all().map(templates.summary) });
    } catch (err) {
        fail(res, err, 'Listing templates failed');
    }
});

router.get('/current', (req, res) => {
    try {
        res.json({ services: templates.currentServices() });
    } catch (err) {
        fail(res, err, 'Reading the services failed');
    }
});

router.get('/:id', (req, res) => {
    try {
        res.json(templates.get(req.params.id));
    } catch (err) {
        fail(res, err, 'Reading the template failed');
    }
});

router.get('/:id/file', (req, res) => {
    try {
        const t = templates.get(req.params.id);
        const slug = t.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'template';
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="blitqs-services-${slug}.json"`);
        res.send(JSON.stringify(templates.toFile(t), null, 2));
    } catch (err) {
        fail(res, err, 'Download failed');
    }
});

router.post('/', async (req, res) => {
    try {
        res.status(201).json(await templates.save(req.body, { by: who(req) }));
    } catch (err) {
        fail(res, err, 'Saving the template failed');
    }
});

router.put('/:id', async (req, res) => {
    try {
        res.json(await templates.save(req.body, { id: req.params.id, by: who(req) }));
    } catch (err) {
        fail(res, err, 'Saving the template failed');
    }
});

router.delete('/:id', async (req, res) => {
    try {
        await templates.remove(req.params.id);
        res.json({ deleted: true });
    } catch (err) {
        fail(res, err, 'Deleting the template failed');
    }
});

/** One apply at a time: two at once would both create the same services. */
let applying = false;
router.post('/:id/apply', async (req, res) => {
    const { mode = 'add', skip = [], dryRun = true } = req.body || {};
    try {
        const t = templates.get(req.params.id);
        if (dryRun !== false) return res.json({ dryRun: true, ...(await templates.preview(t, { mode, skip })) });
        if (applying) return res.status(409).json({ error: 'A template is already being applied, please wait' });
        applying = true;
        try {
            res.json({ dryRun: false, ...(await templates.apply(t, { mode, skip })) });
        } finally {
            applying = false;
        }
    } catch (err) {
        fail(res, err, 'Applying the template failed');
    }
});

module.exports = router;
