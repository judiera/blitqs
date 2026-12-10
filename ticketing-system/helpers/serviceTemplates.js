/**
 * Service templates: ready-made service lists (kiosk menus) for a type of company.
 *
 * - Built-in templates are read-only JSON files in templates/services/ (one per company type).
 * - Templates made by an administrator are saved as site preferences `service_template:<id>`
 *   (one per template), so backups and the configuration export carry them.
 * - A template file (download / upload) is the same JSON:
 *     { format: 'blitqs-service-template', version: 1, name, companyType, description,
 *       services: [ { title: { fr, mg, en }, description?: { fr, mg, en }, prefix?, picture?,
 *                     color?, display?: 'list' | 'grid', sla?: '<SLA name>', children?: [...] } ] }
 *
 * Applying a template:
 *   add      creates the services that are missing. A service with the same title under the same
 *            parent is reused (nothing changes on it), so applying a template twice adds nothing.
 *   replace  deletes every current service and creates the template's. Refused while tickets are
 *            waiting or being served. A configuration backup is saved first; agents' service lists
 *            are emptied (their services are gone). Past tickets keep their (deleted) service id.
 * `skip` lists node paths not to apply ("0" = first top-level service, "0.2" = its third child);
 * skipping a service skips everything below it.
 */
const fs = require('fs');
const path = require('path');
const db = require('../models');
const store = require('./memoryStore');
const { cleanPicturePath, syncHasChild, openTicketCount, destroyServices, removeFromAgents } = require('./serviceTree');
const { cleanPrefix, PREFIX_ERROR } = require('./numbering');
const { saveBackup } = require('./dataTools/archive');

const FORMAT = 'blitqs-service-template';
const BUILTIN_DIR = path.join(__dirname, '..', 'templates', 'services');
const KEY_PREFIX = 'service_template:';
const LANGS = ['fr', 'mg', 'en'];
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const DEFAULT_COLOR = '#4caf50'; // "automatic" palette color on the kiosk
const TEXT_MAX = 255;
const MAX_NODES = 300;
const MAX_DEPTH = 5;
const MAX_CUSTOM = 100;
const MAX_STORED = 60000; // SitePreferences.value is a TEXT column (64 KB)

const COMPANY_TYPES = [
    { id: 'telecom', label: 'Telecom operator' },
    { id: 'hospital', label: 'Hospital' },
    { id: 'bank', label: 'Bank' },
    { id: 'public', label: 'Public service' },
    { id: 'airport', label: 'Airport' },
    { id: 'lab', label: 'Medical analysis center' },
    { id: 'other', label: 'Other' },
];
const TYPE_IDS = COMPANY_TYPES.map(t => t.id);

const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const text = (v) => (v === null || v === undefined ? '' : String(v).trim());

/* ------------------------------------------------------------------------------------------ */
/* Validation                                                                                  */
/* ------------------------------------------------------------------------------------------ */

/** { fr, mg, en } from an object (or a plain string, used for every language). */
function langs(value) {
    if (typeof value === 'string') {
        const v = value.trim();
        return v ? { fr: v, mg: v, en: v } : {};
    }
    const out = {};
    if (value && typeof value === 'object') {
        LANGS.forEach(l => { const v = text(value[l]); if (v) out[l] = v; });
    }
    return out;
}

/**
 * Checks and normalises a template (from a file, the editor or a built-in file).
 * Returns { name, companyType, description, services } or throws a 400 error naming the service.
 */
function cleanTemplate(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(400, 'Not a service template');
    if (raw.format && raw.format !== FORMAT) fail(400, `Not a service template file (format "${raw.format}")`);
    const nameValue = typeof raw.name === 'object' && raw.name ? (raw.name.en || raw.name.fr || raw.name.mg) : raw.name;
    const name = text(nameValue).slice(0, 80);
    if (!name) fail(400, 'Give the template a name');
    const companyType = TYPE_IDS.includes(text(raw.companyType)) ? text(raw.companyType) : 'other';
    const description = text(raw.description).slice(0, 500);
    if (!Array.isArray(raw.services) || !raw.services.length) fail(400, 'The template has no service');

    let count = 0;
    const walk = (nodes, depth, where) => nodes.map((n, i) => {
        const at = `${where}${i + 1}`;
        if (!n || typeof n !== 'object') fail(400, `Service ${at}: not a service`);
        if (++count > MAX_NODES) fail(400, `At most ${MAX_NODES} services in a template`);
        if (depth > MAX_DEPTH) fail(400, `Service ${at}: at most ${MAX_DEPTH} levels of sub-menus`);
        const title = langs(n.title);
        const label = title.en || title.fr || title.mg;
        if (!label) fail(400, `Service ${at}: a title is required (fr, mg or en)`);
        const description = langs(n.description);
        const long = [...Object.values(title), ...Object.values(description)].find(v => v.length > TEXT_MAX);
        if (long) fail(400, `"${label}": text too long (${TEXT_MAX} characters max)`);
        const prefix = cleanPrefix(n.prefix);
        if (prefix === undefined) fail(400, `"${label}": ${PREFIX_ERROR}`);
        const picture = cleanPicturePath(n.picture);
        if (picture === undefined) fail(400, `"${label}": invalid picture (icon:<name>, /gallery/<file> or an http(s) URL)`);
        const color = text(n.color) || DEFAULT_COLOR;
        if (!HEX.test(color)) fail(400, `"${label}": invalid color "${color}" (use #rrggbb)`);
        const display = text(n.display).toLowerCase() || 'list';
        if (!['list', 'grid'].includes(display)) fail(400, `"${label}": display must be "list" or "grid"`);
        if (n.children !== undefined && !Array.isArray(n.children)) fail(400, `"${label}": children must be a list`);
        const out = { title };
        if (Object.keys(description).length) out.description = description;
        if (prefix) out.prefix = prefix;
        if (picture) out.picture = picture;
        if (color.toLowerCase() !== DEFAULT_COLOR) out.color = color;
        if (display !== 'list') out.display = display;
        const sla = text(n.sla).slice(0, 80);
        if (sla) out.sla = sla;
        if (n.children && n.children.length) out.children = walk(n.children, depth + 1, `${at}.`);
        return out;
    });
    return { name, companyType, description, services: walk(raw.services, 1, '') };
}

const countNodes = (nodes = []) => nodes.reduce((sum, n) => sum + 1 + countNodes(n.children), 0);
const titleOf = (n) => n.title.en || n.title.fr || n.title.mg;

/* ------------------------------------------------------------------------------------------ */
/* Storage                                                                                     */
/* ------------------------------------------------------------------------------------------ */

let builtins = null;
function builtIn() {
    if (builtins) return builtins;
    builtins = [];
    let files = [];
    try {
        files = fs.readdirSync(BUILTIN_DIR).filter(f => f.endsWith('.json'));
    } catch (err) {
        console.error(`[service-templates] no built-in templates (${BUILTIN_DIR}):`, err.message);
    }
    for (const file of files) {
        try {
            const raw = JSON.parse(fs.readFileSync(path.join(BUILTIN_DIR, file), 'utf8'));
            builtins.push({ id: text(raw.id) || path.basename(file, '.json'), builtIn: true, ...cleanTemplate(raw) });
        } catch (err) {
            console.error(`[service-templates] ${file} skipped:`, err.message);
        }
    }
    const order = (t) => { const i = TYPE_IDS.indexOf(t.companyType); return i < 0 ? 99 : i; };
    builtins.sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
    return builtins;
}

function custom() {
    return store.preferences.all()
        .filter(p => p.key.startsWith(KEY_PREFIX))
        .map(p => {
            try {
                const t = JSON.parse(p.value);
                return { ...t, id: p.key.slice(KEY_PREFIX.length), builtIn: false };
            } catch {
                return null;
            }
        })
        .filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name));
}

const all = () => [...builtIn(), ...custom()];
const summary = (t) => ({
    id: t.id, name: t.name, companyType: t.companyType, description: t.description, builtIn: t.builtIn,
    serviceCount: countNodes(t.services), groups: t.services.map(titleOf),
    updatedAt: t.updatedAt || null, by: t.by || null,
});

function get(id) {
    const t = all().find(x => x.id === id);
    if (!t) fail(404, 'Template not found');
    return t;
}

/** Saves an administrator's template (new when id is empty). */
async function save(raw, { id, by } = {}) {
    const clean = cleanTemplate(raw);
    if (id) {
        if (builtIn().some(t => t.id === id)) fail(403, 'Built-in templates cannot be changed: duplicate it first');
        if (!custom().some(t => t.id === id)) fail(404, 'Template not found');
    } else if (custom().length >= MAX_CUSTOM) {
        fail(400, `At most ${MAX_CUSTOM} templates`);
    }
    const key = id || `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const value = JSON.stringify({ ...clean, updatedAt: new Date().toISOString(), by: by || '' });
    if (value.length > MAX_STORED) fail(400, 'The template is too large: remove some services or descriptions');
    await db.SitePreference.upsert({ key: KEY_PREFIX + key, value });
    return get(key);
}

async function remove(id) {
    if (builtIn().some(t => t.id === id)) fail(403, 'Built-in templates cannot be deleted');
    const removed = await db.SitePreference.destroy({ where: { key: KEY_PREFIX + id } });
    if (!removed) fail(404, 'Template not found');
}

/** The current services as a template tree (for "save current services as a template"). */
function currentServices() {
    const services = store.services.all().slice().sort((a, b) => a.serviceCode - b.serviceCode);
    const byParent = new Map();
    services.forEach(s => {
        const p = s.parent === null || s.parent === undefined || s.parent === '' ? null : Number(s.parent);
        if (!byParent.has(p)) byParent.set(p, []);
        byParent.get(p).push(s);
    });
    const known = new Set(services.map(s => Number(s.serviceCode)));
    // Services whose parent no longer exists are shown at the top, like the kiosk does
    const roots = services.filter(s => s.parent === null || s.parent === undefined || s.parent === '' || !known.has(Number(s.parent)));
    const seen = new Set();
    const build = (s) => {
        seen.add(Number(s.serviceCode));
        const node = {
            title: { fr: s.title_fr || '', mg: s.title_mg || '', en: s.title_en || '' },
            description: { fr: s.description_fr || '', mg: s.description_mg || '', en: s.description_en || '' },
            prefix: s.prefix || '',
            picture: s.picturePath || '',
            color: s.pictureColor || '',
            display: s.displayType || 'list',
        };
        if (!node.title.fr && !node.title.mg && !node.title.en) node.title.en = s.description || `Service ${s.serviceCode}`;
        const sla = s.slaID ? store.slas.get(Number(s.slaID)) : null;
        if (sla && sla.slaName) node.sla = sla.slaName;
        const kids = (byParent.get(Number(s.serviceCode)) || []).filter(k => !seen.has(Number(k.serviceCode)));
        if (kids.length) node.children = kids.map(build);
        return node;
    };
    return roots.map(build);
}

/** Template as a downloadable file. */
const toFile = (t) => ({
    format: FORMAT, version: 1, name: t.name, companyType: t.companyType, description: t.description, services: t.services,
});

/* ------------------------------------------------------------------------------------------ */
/* Apply                                                                                       */
/* ------------------------------------------------------------------------------------------ */

const norm = (v) => text(v).toLowerCase().replace(/\s+/g, ' ');
const sameParent = (s, parent) => (parent === null
    ? s.parent === null || s.parent === undefined || s.parent === ''
    : Number(s.parent) === Number(parent));

/** An existing service under `parent` with one of the node's titles (same language). */
function findExisting(node, parent) {
    return store.services.find(s => sameParent(s, parent)
        && LANGS.some(l => node.title[l] && norm(s[`title_${l}`]) === norm(node.title[l])));
}

const openTickets = () => openTicketCount();

/**
 * What applying would do, as { create, reuse, remove, agents, openTickets, blocked }.
 * With write = true it also does it.
 */
async function run(template, { mode = 'add', skip = [] } = {}, write = false) {
    if (!['add', 'replace'].includes(mode)) fail(400, 'mode must be "add" or "replace"');
    const skipped = new Set((Array.isArray(skip) ? skip : []).map(String));
    const result = { mode, create: 0, reuse: 0, remove: 0, agents: 0, openTickets: openTickets(), blocked: null, backup: null };

    if (mode === 'replace') {
        result.remove = store.services.all().length;
        result.agents = store.agents.filter(a => (a.serviceCodeList || []).length || (a.priorityServiceCodeList || []).length).length;
        if (result.openTickets) {
            result.blocked = `${result.openTickets} ticket(s) are still waiting or being served. Close them first (Data Tools › Reset today's queue cancels them), or use "Add to current services".`;
        }
    }
    if (write && result.blocked) fail(409, result.blocked);

    if (write && mode === 'replace') {
        result.backup = (await saveBackup('service-template', { kind: 'config' })).name;
        // Past tickets keep the id of their deleted service (helpers/serviceTree.js)
        await destroyServices();
        await removeFromAgents();
    }

    const slaId = (name) => {
        if (!name) return null;
        const sla = store.slas.find(s => norm(s.slaName) === norm(name));
        return sla ? sla.slaID : null;
    };
    const touched = [];
    const walk = async (nodes, parent, where, existingAllowed) => {
        for (let i = 0; i < nodes.length; i += 1) {
            const n = nodes[i];
            const at = where ? `${where}.${i}` : String(i);
            if (skipped.has(at)) continue;
            // In replace mode every service is new; below a new service, all are new
            const existing = existingAllowed && mode === 'add' && parent !== undefined ? findExisting(n, parent) : null;
            let code = null;
            if (existing) {
                result.reuse += 1;
                code = Number(existing.serviceCode);
            } else {
                result.create += 1;
                if (write) {
                    const description = [n.description?.fr, n.description?.en, n.description?.mg, n.title.fr, n.title.en, n.title.mg].find(Boolean) || 'Service';
                    const created = await db.Services.create({
                        title_fr: n.title.fr || null, title_mg: n.title.mg || null, title_en: n.title.en || null,
                        description_fr: n.description?.fr || null, description_mg: n.description?.mg || null, description_en: n.description?.en || null,
                        description: description.slice(0, TEXT_MAX),
                        parent, hasChild: 'no', slaID: slaId(n.sla),
                        picturePath: n.picture || null, pictureColor: n.color || DEFAULT_COLOR,
                        displayType: n.display || 'list', prefix: n.prefix || null,
                    });
                    code = created.serviceCode;
                    touched.push(parent, code);
                }
            }
            if (n.children) await walk(n.children, code, at, !!existing);
        }
    };
    await walk(template.services, null, '', true);
    if (write) await syncHasChild(touched);
    return result;
}

module.exports = {
    FORMAT, COMPANY_TYPES, KEY_PREFIX,
    cleanTemplate, all, get, summary, save, remove, currentServices, toFile, countNodes,
    preview: (template, options) => run(template, options, false),
    apply: (template, options) => run(template, options, true),
    _resetBuiltIns: () => { builtins = null; },
};
