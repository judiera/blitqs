/**
 * CSV import of services (POST /services/import, see helpers/importCommon.js).
 *
 * Columns: code; parent_code; title_fr; title_mg; title_en; description_fr; description_mg;
 * description_en; sla; picture; color; display; prefix
 *
 * - code: an existing service code -> update; empty -> new service; a new code -> new service
 *   with that code (so other rows of the file can use it as their parent).
 * - parent_code: empty = top level; else an existing service or a code of the file.
 * - sla: SLA name or id, empty = none. picture: empty (automatic), icon:<name>,
 *   /gallery/<file> or an http(s) URL. color: #rrggbb (default #4caf50). display: list | grid.
 * - prefix: ticket number prefix, 1 to 3 letters, empty = none. Without a prefix column, an
 *   updated service keeps its prefix.
 */
const db = require('../models');
const store = require('./memoryStore');
const { cell, positiveInt, lineOf, applyRow } = require('./importCommon');
const { cleanPrefix, PREFIX_ERROR } = require('./numbering');

const HEX = /(^#[0-9A-F]{6}$)|(^#[0-9A-F]{8}$)/i;
const DEFAULT_COLOR = '#4caf50';
const TEXT_MAX = 255;

function findSla(value) {
    const v = String(value ?? '').trim();
    if (!v) return { id: null };
    const byId = positiveInt(v) ? store.slas.get(Number(v)) : null;
    if (byId) return { id: byId.slaID };
    const byName = store.slas.find(s => String(s.slaName ?? '').trim().toLowerCase() === v.toLowerCase());
    return byName ? { id: byName.slaID } : { error: `SLA "${v}" does not exist` };
}

/** One row -> planned result (no check across rows). */
function planRow(row, index, cleanPicturePath) {
    const r = { row: lineOf(index), action: 'create', label: '' };
    const codeRaw = cell(row, 'code', 'service_code', 'servicecode');
    const code = codeRaw ? positiveInt(codeRaw) : null;
    const titles = {
        title_fr: cell(row, 'title_fr', 'titre_fr') || null,
        title_mg: cell(row, 'title_mg', 'titre_mg') || null,
        title_en: cell(row, 'title_en', 'titre_en') || null,
    };
    r.label = titles.title_fr || titles.title_en || titles.title_mg || (codeRaw ? `Service ${codeRaw}` : '');
    if (codeRaw && !code) return { ...r, error: 'The code must be a positive whole number' };
    if (code) {
        r.code = code;
        if (store.services.get(code)) r.action = 'update';
    }
    if (!titles.title_fr && !titles.title_mg && !titles.title_en) {
        return { ...r, error: 'At least one title is required (title_fr, title_mg or title_en)' };
    }
    const descriptions = {
        description_fr: cell(row, 'description_fr') || null,
        description_mg: cell(row, 'description_mg') || null,
        description_en: cell(row, 'description_en') || null,
    };
    const tooLong = Object.entries({ ...titles, ...descriptions }).find(([, v]) => v && v.length > TEXT_MAX);
    if (tooLong) return { ...r, error: `${tooLong[0]} is too long (${TEXT_MAX} characters max)` };

    const parentRaw = cell(row, 'parent_code', 'parent', 'parent_id');
    const parent = parentRaw ? positiveInt(parentRaw) : null;
    if (parentRaw && !parent) return { ...r, error: 'The parent code must be a positive whole number' };
    if (parent && code && parent === code) return { ...r, error: 'A service cannot be its own parent' };

    const sla = findSla(cell(row, 'sla', 'sla_name', 'sla_id'));
    if (sla.error) return { ...r, error: sla.error };

    const picture = cleanPicturePath(cell(row, 'picture', 'picture_path', 'icon', 'image'));
    if (picture === undefined) {
        return { ...r, error: 'Invalid picture: leave it empty (automatic) or use icon:<name>, /gallery/<file> or an http(s) URL' };
    }
    const color = cell(row, 'color', 'colour', 'couleur', 'picture_color') || DEFAULT_COLOR;
    if (!HEX.test(color)) return { ...r, error: `Invalid color "${color}": use #rrggbb` };
    const display = (cell(row, 'display', 'display_type', 'affichage') || 'list').toLowerCase();
    if (!['list', 'grid'].includes(display)) return { ...r, error: 'display must be "list" or "grid"' };

    const prefixNames = ['prefix', 'prefixe', 'préfixe'];
    const hasPrefixColumn = prefixNames.some(n => row[n] !== undefined);
    const prefix = cleanPrefix(cell(row, ...prefixNames));
    if (prefix === undefined) return { ...r, error: PREFIX_ERROR };

    const description = [descriptions.description_fr, descriptions.description_en, descriptions.description_mg,
        titles.title_fr, titles.title_en, titles.title_mg].find(Boolean);
    r.values = { ...titles, ...descriptions, description, parent, slaID: sla.id, picturePath: picture, pictureColor: color, displayType: display };
    if (hasPrefixColumn || r.action === 'create') r.values.prefix = prefix;
    return r;
}

function makeServiceImport({ cleanPicturePath, syncHasChild }) {
    function plan(rows) {
        const results = rows.map((row, i) => planRow(row, i, cleanPicturePath));

        const seen = new Map();
        results.forEach(r => {
            if (r.error || !r.code) return;
            if (seen.has(r.code)) r.error = `Code ${r.code} is already used on line ${seen.get(r.code)}`;
            else seen.set(r.code, r.row);
        });

        // Parents must exist (service or valid row of the file) and never loop. A row in error
        // can break the rows below it, so repeat until nothing changes.
        for (let changed = true; changed;) {
            changed = false;
            const fileRows = new Map(results.filter(r => !r.error && r.code).map(r => [r.code, r]));
            const exists = (c) => fileRows.has(c) || !!store.services.get(c);
            const parentOf = (c) => {
                if (fileRows.has(c)) return fileRows.get(c).values.parent;
                const p = store.services.get(c)?.parent;
                return p ? Number(p) : null;
            };
            for (const r of results) {
                if (r.error || !r.values.parent) continue;
                const p = r.values.parent;
                if (!exists(p)) {
                    r.error = `Parent ${p} does not exist (not a service, nor a valid row of this file)`;
                    changed = true;
                    continue;
                }
                if (!r.code) continue; // a new service without code cannot be anyone's parent
                const visited = new Set();
                for (let c = p; c; c = parentOf(c)) {
                    if (c === r.code) { r.error = 'Circular parents: this service would be inside itself'; changed = true; break; }
                    if (visited.has(c)) break;
                    visited.add(c);
                }
            }
        }
        return results;
    }

    async function apply(results) {
        const touched = [];
        const pending = new Set(results.filter(r => r.action === 'create' && r.code).map(r => r.code));
        const failed = new Set();
        const queue = [...results];
        while (queue.length) {
            // Parents first: take a row whose parent is not still waiting to be created
            let index = queue.findIndex(r => !pending.has(r.values.parent));
            if (index < 0) index = 0;
            const [r] = queue.splice(index, 1);
            if (failed.has(r.values.parent)) {
                r.error = `Not saved: parent ${r.values.parent} could not be created`;
            } else {
                await applyRow(r, async () => {
                    if (r.action === 'update') {
                        const before = store.services.get(r.code);
                        await db.Services.update(r.values, { where: { serviceCode: r.code } });
                        touched.push(before?.parent, r.values.parent, r.code);
                    } else {
                        const created = await db.Services.create({ ...r.values, hasChild: 'no', ...(r.code ? { serviceCode: r.code } : {}) });
                        r.code = created.serviceCode;
                        touched.push(r.values.parent, r.code);
                    }
                });
            }
            if (r.error && r.action === 'create' && r.code) failed.add(r.code);
            pending.delete(r.code);
        }
        await syncHasChild(touched);
    }

    return { plan, apply };
}

module.exports = { makeServiceImport };
