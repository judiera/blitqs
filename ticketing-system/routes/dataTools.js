/**
 * Data tools (admin only): data export, configuration export / import, backups.
 * Helpers in helpers/dataTools/. The report builder, Excel exports and the resets are the Pro
 * "reports" module (pro/reports/), mounted on the same path.
 *
 *   GET    /data-tools/datasets                   datasets, fields, measures + filter choices
 *   POST   /data-tools/export          { datasets: [], filters, lang, format: zip|xlsx }   several tables
 *                                                 at once; xlsx needs the Pro reports module
 *   GET    /data-tools/config/export?files=1      configuration archive (.zip)
 *   POST   /data-tools/config/import   multipart file, dryRun=1|0, tickets=1|0, confirm=IMPORT
 *   GET    /data-tools/backups                    automatic / manual backups
 *   POST   /data-tools/backups                    take a full backup now
 *   GET    /data-tools/backups/:name              download
 *   POST   /data-tools/backups/:name/restore { confirm: RESTORE }
 */
const express = require('express');
const fs = require('fs');
const multer = require('multer');
const router = express.Router();
const db = require('../models');
const store = require('../helpers/memoryStore');
const { adminAuth } = require('../middleware/auth');
const { describe, byKey, cleanFilters, lookups, STATUS, MAX_ROWS } = require('../helpers/dataTools/datasets');
const files = require('../helpers/dataTools/files');
const archive = require('../helpers/dataTools/archive');
const modules = require('../helpers/modules');
const { exclusive } = require('../helpers/dataTools/lock');

router.use(adminAuth);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024 * 1024 } });

const fail = (res, err, fallback) => {
    if (!err.status || err.status >= 500) console.error(`[data-tools] ${fallback}:`, err);
    res.status(err.status || 500).json({ error: err.status ? err.message : `${fallback}: ${err.message}` });
};

const who = (req) => (req.agent && (req.agent.agentName || req.agent.name)) || '';

/* ------------------------------------------------------------------------------------------ */
/* Datasets (data export; the Pro report builder uses them too)                                */
/* ------------------------------------------------------------------------------------------ */

router.get('/datasets', (req, res) => {
    const lk = lookups(req.query.lang);
    res.json({
        datasets: describe(),
        maxRows: MAX_ROWS,
        choices: {
            services: [...lk.services.values()]
                .sort((a, b) => a.serviceCode - b.serviceCode)
                .map(s => ({ id: s.serviceCode, title: lk.serviceTitle(s.serviceCode), parent: s.parent ?? null, folder: s.hasChild === 'yes' })),
            agents: [...lk.agents.values()].sort((a, b) => String(a.agentName).localeCompare(String(b.agentName))).map(a => ({ id: a.agentID, name: a.agentName })),
            counters: [...lk.counters.values()].map(c => c.name),
            statuses: Object.entries(STATUS).map(([id, label]) => ({ id: Number(id), label })),
        },
    });
});

/* ------------------------------------------------------------------------------------------ */
/* Data export (several tables at once)                                                        */
/* ------------------------------------------------------------------------------------------ */

router.post('/export', async (req, res) => {
    try {
        const body = req.body || {};
        const keys = (Array.isArray(body.datasets) && body.datasets.length ? body.datasets : [...byKey.keys()]).filter(k => byKey.has(k));
        if (!keys.length) return res.status(400).json({ error: 'Choose at least one kind of data' });
        const filters = cleanFilters(body.filters || {});
        if (filters.error) return res.status(400).json({ error: filters.error });
        const format = body.format === 'xlsx' ? 'xlsx' : 'zip';
        if (format === 'xlsx' && !modules.has('reports')) return res.status(403).json({ error: 'Excel exports are part of BlitQS Pro: choose CSV files' });
        const lk = lookups(body.lang);

        const tables = [];
        const info = [['Export', 'BlitQS data'], ['Period (tickets)', `${filters.from} to ${filters.to}`]];
        for (const key of keys) {
            const ds = byKey.get(key);
            const { rows, truncated } = await ds.load(filters, lk);
            tables.push({ name: ds.label, key, columns: ds.fields.map(({ key: k, label, type }) => ({ key: k, label, type })), rows });
            info.push([ds.label, `${rows.length} lines${truncated ? ' (cut: choose a shorter period)' : ''}`]);
        }
        info.push(['Created', new Date().toLocaleString()]);
        if (who(req)) info.push(['By', who(req)]);

        if (format === 'xlsx') {
            const buffer = await files.toXlsx(tables, { info });
            return files.sendFile(res, buffer, files.fileName('blitqs-data', 'xlsx'), files.TYPES.xlsx);
        }
        const AdmZip = require('adm-zip');
        const zip = new AdmZip();
        tables.forEach(t => zip.addFile(`${t.key}.csv`, Buffer.from(files.toCsv(t), 'utf8')));
        zip.addFile('README.txt', Buffer.from(info.map(([k, v]) => `${k}: ${v}`).join('\r\n'), 'utf8'));
        files.sendFile(res, zip.toBuffer(), files.fileName('blitqs-data', 'zip'), files.TYPES.zip);
    } catch (err) {
        fail(res, err, 'Export failed');
    }
});

/* ------------------------------------------------------------------------------------------ */
/* Configuration export / import                                                               */
/* ------------------------------------------------------------------------------------------ */

router.get('/config/export', async (req, res) => {
    try {
        const withFiles = req.query.files !== '0';
        const withTickets = req.query.tickets === '1';
        const { buffer } = await archive.buildArchive({ kind: withTickets ? 'full' : 'config', files: withFiles });
        files.sendFile(res, buffer, files.fileName(withTickets ? 'blitqs-full' : 'blitqs-config', 'zip'), files.TYPES.zip);
    } catch (err) {
        fail(res, err, 'Configuration export failed');
    }
});

router.post('/config/import', upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Choose a BlitQS .zip file' });
    const dryRun = req.body.dryRun !== '0' && req.body.dryRun !== 'false';
    const tickets = req.body.tickets === '1' || req.body.tickets === 'true';
    try {
        if (dryRun) {
            const plan = await archive.plan(archive.readArchive(req.file.buffer));
            return res.json({ dryRun: true, ...plan });
        }
        if (String(req.body.confirm || '').trim().toUpperCase() !== 'IMPORT') {
            return res.status(400).json({ error: 'Type IMPORT to confirm' });
        }
        await exclusive(res, 'an import', async () => {
            const result = await archive.restore(req.file.buffer, { tickets, backupReason: 'before-import' });
            console.log(`[data-tools] Configuration imported by ${who(req)} (backup ${result.backup.name})`);
            res.json({ imported: true, ...result });
        });
    } catch (err) {
        fail(res, err, 'Import failed');
    }
});

/* ------------------------------------------------------------------------------------------ */
/* Backups                                                                                     */
/* ------------------------------------------------------------------------------------------ */

router.get('/backups', (req, res) => {
    try {
        res.json({ folder: require('../config').paths.backups, backups: archive.listBackups() });
    } catch (err) {
        fail(res, err, 'Listing the backups failed');
    }
});

router.post('/backups', async (req, res) => {
    try {
        await exclusive(res, 'a backup', async () => {
            const withFiles = !!(req.body && req.body.files);
            res.json(await archive.saveBackup('manual', { kind: 'full', files: withFiles }));
        });
    } catch (err) {
        fail(res, err, 'Backup failed');
    }
});

router.get('/backups/:name', (req, res) => {
    const p = archive.backupPath(req.params.name);
    if (!p) return res.status(404).json({ error: 'Backup not found' });
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    res.download(p, req.params.name);
});

router.post('/backups/:name/restore', async (req, res) => {
    const p = archive.backupPath(req.params.name);
    if (!p) return res.status(404).json({ error: 'Backup not found' });
    if (String((req.body && req.body.confirm) || '').trim().toUpperCase() !== 'RESTORE') {
        return res.status(400).json({ error: 'Type RESTORE to confirm' });
    }
    try {
        await exclusive(res, 'a restore', async () => {
            const result = await archive.restore(fs.readFileSync(p), { tickets: true, backupReason: 'before-restore' });
            console.log(`[data-tools] Backup ${req.params.name} restored by ${who(req)}`);
            res.json({ restored: true, ...result });
        });
    } catch (err) {
        fail(res, err, 'Restore failed');
    }
});

module.exports = router;
