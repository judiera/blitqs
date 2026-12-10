/**
 * BlitQS archives (.zip): the configuration of a site, optionally with its ticket history.
 *
 *   manifest.json            { app: 'BlitQS', format: 1, kind: 'config' | 'full', createdAt, database, tables: { name: rows } }
 *   tables/<Model>.json      rows of one table, as stored (ids kept, so links between tables stay right)
 *   files/branding/...       uploaded logo(s)
 *   files/media/...          screen media (videos, pictures)
 *   files/gallery/...        kiosk / service pictures
 *
 * kind 'config': services, SLA, counters, agents (with their password hashes, so accounts keep
 * working: the file is sensitive), roles, wrap-up codes, preferences, screen layouts, news,
 * emergency alerts, tokens. kind 'full' (backups taken before a reset) adds the tickets and their
 * history, data, comments and wrap-up codes.
 *
 * Restoring replaces: every table found in the archive is emptied and filled again from it,
 * in one transaction; tables not in the archive are left alone. Files are added / overwritten,
 * existing files are not deleted.
 */
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const db = require('../../models');
const config = require('../../config');
const store = require('../memoryStore');
const { localDate } = require('./files');

const FORMAT = 1;
// Insert order: tables others point to come first
const CONFIG_MODELS = ['Role', 'StatusCode', 'SLA', 'Counter', 'Services', 'Agent', 'WrapUpCode',
    'SitePreference', 'DisplayConfig', 'BreakingNews', 'EmergencyInfo', 'Token'];
const DATA_MODELS = ['Ticket', 'TicketHistory', 'TicketData', 'TicketComment', 'TicketWrapUpCode'];
const FILE_DIRS = ['branding', 'media', 'gallery'];
const MAX_FILE = 300 * 1024 * 1024; // bigger files (long videos) are skipped: the archive is built in memory

const LABELS = {
    Role: 'Roles', StatusCode: 'Status codes', SLA: 'SLA profiles', Counter: 'Counters', Services: 'Services',
    Agent: 'Agents', WrapUpCode: 'Wrap-up codes', SitePreference: 'Preferences', DisplayConfig: 'Screen layouts',
    BreakingNews: 'News ticker', EmergencyInfo: 'Emergency alerts', Token: 'Tokens', Ticket: 'Tickets',
    TicketHistory: 'Ticket events', TicketData: 'Ticket notes', TicketComment: 'Ticket comments', TicketWrapUpCode: 'Ticket wrap-up codes',
};

const tableName = (model) => {
    const t = model.getTableName();
    return typeof t === 'string' ? t : t.tableName;
};

/** Files of a folder, recursively: [{ abs, rel }] (rel uses /). */
function listFiles(dir, base = dir) {
    if (!fs.existsSync(dir)) return [];
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...listFiles(abs, base));
        else if (entry.isFile()) out.push({ abs, rel: path.relative(base, abs).split(path.sep).join('/') });
    }
    return out;
}

/** Builds an archive. Returns { buffer, manifest }. */
async function buildArchive({ kind = 'config', files = true } = {}) {
    const zip = new AdmZip();
    const models = kind === 'full' ? [...CONFIG_MODELS, ...DATA_MODELS] : CONFIG_MODELS;
    const tables = {};
    for (const name of models) {
        const rows = await db[name].findAll({ raw: true });
        tables[name] = rows.length;
        zip.addFile(`tables/${name}.json`, Buffer.from(JSON.stringify(rows), 'utf8'));
    }
    const fileCounts = {};
    let skipped = 0;
    if (files) {
        for (const dir of FILE_DIRS) {
            const list = listFiles(config.paths[dir]);
            fileCounts[dir] = 0;
            for (const f of list) {
                const size = fs.statSync(f.abs).size;
                if (size > MAX_FILE) { skipped += 1; continue; }
                zip.addLocalFile(f.abs, path.posix.dirname(`files/${dir}/${f.rel}`), path.posix.basename(f.rel));
                fileCounts[dir] += 1;
            }
        }
    }
    const manifest = {
        app: 'BlitQS',
        format: FORMAT,
        kind,
        createdAt: new Date().toISOString(),
        database: config.db.name,
        demo: !!config.demo.enabled,
        tables,
        files: fileCounts,
        skippedFiles: skipped,
    };
    zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));
    return { buffer: zip.toBuffer(), manifest };
}

/** Reads and checks an archive. Returns { zip, manifest, tables: { name: rows } } or throws (status 400). */
function readArchive(buffer) {
    const fail = (msg) => { const e = new Error(msg); e.status = 400; throw e; };
    let zip;
    try { zip = new AdmZip(buffer); } catch { fail('This file is not a ZIP archive'); }
    const entry = zip.getEntry('manifest.json');
    if (!entry) fail('This ZIP is not a BlitQS configuration file (manifest.json is missing)');
    let manifest;
    try { manifest = JSON.parse(entry.getData().toString('utf8')); } catch { fail('manifest.json cannot be read'); }
    if (manifest.app !== 'BlitQS') fail('This ZIP is not a BlitQS configuration file');
    if (Number(manifest.format) > FORMAT) fail('This file was made by a newer version of BlitQS: update this server first');
    const tables = {};
    for (const name of [...CONFIG_MODELS, ...DATA_MODELS]) {
        const e = zip.getEntry(`tables/${name}.json`);
        if (!e) continue;
        let rows;
        try { rows = JSON.parse(e.getData().toString('utf8')); } catch { fail(`tables/${name}.json cannot be read`); }
        if (!Array.isArray(rows)) fail(`tables/${name}.json is not a list`);
        tables[name] = rows;
    }
    if (!Object.keys(tables).length) fail('The archive holds no table');
    if (tables.Agent && !tables.Agent.some(a => a.role === 'admin' || Number(a.roleId) === 1)) {
        fail('The archive has no administrator account: importing it would lock everyone out');
    }
    return { zip, manifest, tables };
}

/** Files of the archive per folder: { branding: n, ... } (unsafe paths are ignored). */
function archiveFiles(zip) {
    const out = [];
    zip.getEntries().forEach(e => {
        if (e.isDirectory) return;
        const m = /^files\/(branding|media|gallery)\/(.+)$/.exec(e.entryName);
        if (!m) return;
        const rel = m[2];
        if (rel.split('/').some(p => p === '..' || p === '' || p.includes(':'))) return;
        out.push({ entry: e, dir: m[1], rel });
    });
    return out;
}

/** What a restore would change: [{ table, label, current, incoming }] + files. */
async function plan({ zip, manifest, tables }) {
    const lines = [];
    for (const name of [...CONFIG_MODELS, ...DATA_MODELS]) {
        if (!tables[name]) continue;
        lines.push({ table: name, label: LABELS[name] || name, current: await db[name].count(), incoming: tables[name].length });
    }
    const files = {};
    archiveFiles(zip).forEach(f => { files[f.dir] = (files[f.dir] || 0) + 1; });
    return { manifest, tables: lines, files, includesTickets: DATA_MODELS.some(n => tables[n]) };
}

/** Row from the archive -> row for INSERT: known columns only, dates as Date. */
function toInsertRow(model, row) {
    const attrs = model.rawAttributes;
    const out = {};
    for (const [key, attr] of Object.entries(attrs)) {
        if (!(key in row)) continue;
        let v = row[key];
        const type = attr.type && attr.type.key;
        if (v !== null && v !== undefined && (type === 'DATE' || type === 'DATEONLY') && !(v instanceof Date)) v = new Date(v);
        if (v instanceof Date && Number.isNaN(v.getTime())) v = null;
        if (type === 'BOOLEAN' && v !== null && v !== undefined) v = v === true || v === 1 || v === '1' || v === 'true';
        out[attr.field || key] = v;
    }
    return out;
}

/** Empties the given tables and fills them from the archive, in one transaction. */
async function writeTables(tables) {
    const qi = db.sequelize.getQueryInterface();
    const names = [...CONFIG_MODELS, ...DATA_MODELS].filter(n => tables[n]);
    await db.sequelize.transaction(async (transaction) => {
        // Links are restored together: check them only at the end (deleting services would
        // otherwise empty agents' links, deleting agents would be refused because of tickets)
        await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0', { transaction });
        try {
            for (const name of [...names].reverse()) {
                await db.sequelize.query(`DELETE FROM \`${tableName(db[name])}\``, { transaction });
            }
            for (const name of names) {
                const model = db[name];
                const rows = tables[name].map(r => toInsertRow(model, r));
                for (let i = 0; i < rows.length; i += 500) {
                    await qi.bulkInsert(tableName(model), rows.slice(i, i + 500), { transaction });
                }
            }
        } finally {
            await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1', { transaction });
        }
    });
}

/** Copies the archive's files into the data folders. Returns the number written. */
function writeFiles(zip) {
    let n = 0;
    for (const f of archiveFiles(zip)) {
        const root = path.resolve(config.paths[f.dir]);
        const target = path.resolve(root, ...f.rel.split('/'));
        if (!target.startsWith(root + path.sep)) continue; // never outside the folder
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, f.entry.getData());
        n += 1;
    }
    return n;
}

/**
 * Restores an archive (replace). options.tickets: also restore the ticket tables when the
 * archive has them (default true). A backup of the current state is saved first.
 */
async function restore(buffer, { tickets = true, backupReason = 'before-import' } = {}) {
    const archive = readArchive(buffer);
    const tables = { ...archive.tables };
    if (!tickets) DATA_MODELS.forEach(n => delete tables[n]);
    const backup = await saveBackup(backupReason, { kind: tickets && DATA_MODELS.some(n => tables[n]) ? 'full' : 'config' });
    await writeTables(tables);
    const files = writeFiles(archive.zip);
    await store.reload();
    return { restored: Object.keys(tables).map(n => ({ table: n, label: LABELS[n] || n, rows: tables[n].length })), files, backup };
}

/* ------------------------------------------------------------------------------------------ */
/* Backups                                                                                     */
/* ------------------------------------------------------------------------------------------ */

const BACKUP_NAME = /^blitqs-(full|config)-[\w-]+\.zip$/;
const backupDir = () => config.paths.backups;

/** Saves an archive in the backups folder. Returns { name, size, kind }. */
async function saveBackup(reason, { kind = 'full', files = false } = {}) {
    // Resets and imports never delete uploaded files: the backup only needs the tables
    const { buffer } = await buildArchive({ kind, files });
    fs.mkdirSync(backupDir(), { recursive: true });
    const d = new Date();
    const stamp = `${localDate(d)}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
    const why = String(reason || 'manual').replace(/[^a-z0-9-]+/gi, '-').slice(0, 30);
    const name = `blitqs-${kind}-${stamp}-${why}.zip`;
    fs.writeFileSync(path.join(backupDir(), name), buffer);
    return { name, size: buffer.length, kind };
}

function listBackups() {
    if (!fs.existsSync(backupDir())) return [];
    return fs.readdirSync(backupDir())
        .filter(n => BACKUP_NAME.test(n))
        .map(n => {
            const st = fs.statSync(path.join(backupDir(), n));
            return { name: n, size: st.size, createdAt: st.mtime.toISOString(), kind: n.startsWith('blitqs-full') ? 'full' : 'config' };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Absolute path of a backup, or null (name checked: no path tricks). */
function backupPath(name) {
    if (!BACKUP_NAME.test(String(name || ''))) return null;
    const p = path.join(backupDir(), name);
    return fs.existsSync(p) ? p : null;
}

module.exports = {
    CONFIG_MODELS, DATA_MODELS, LABELS,
    /** Optional modules add their ticket-related tables to backups and resets (after the tickets). */
    addDataModel: (name, label) => { if (!DATA_MODELS.includes(name)) DATA_MODELS.push(name); if (label) LABELS[name] = label; },
    buildArchive, readArchive, plan, restore, writeTables,
    saveBackup, listBackups, backupPath,
};
