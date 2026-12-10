/**
 * Shared pieces of the CSV imports (services, wrap-up codes, agents).
 *
 * The admin parses the CSV file and posts its rows as objects keyed by the column headers:
 *   POST /<resource>/import  { rows: [{ header: value, ... }], dryRun: true|false }
 * Every import first plans all rows (no write): each row gets an action ('create', 'update')
 * or an error. With dryRun the plan is returned as is; otherwise the valid rows are applied
 * and rows with an error are skipped. A row describes the whole item: an empty cell means
 * empty / default, so re-importing an export changes nothing.
 */

const MAX_ROWS = 2000;

/** "Title FR" / "titre_fr" / "Catégorie" -> "title_fr" / "titre_fr" / "categorie" */
function normKey(key) {
    return String(key ?? '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().trim()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
}

/** Rows with normalised keys and trimmed string values. Returns { rows } or { error }. */
function normalizeRows(rows) {
    if (!Array.isArray(rows)) return { error: 'rows must be a list' };
    if (!rows.length) return { error: 'The file has no data row' };
    if (rows.length > MAX_ROWS) return { error: `At most ${MAX_ROWS} rows per import` };
    return {
        rows: rows.map(r => {
            const out = {};
            if (r && typeof r === 'object') {
                for (const [k, v] of Object.entries(r)) out[normKey(k)] = v === null || v === undefined ? '' : String(v).trim();
            }
            return out;
        }),
    };
}

/** First non-undefined cell among the accepted header names ('' when none). */
function cell(row, ...names) {
    for (const n of names) if (row[n] !== undefined) return row[n];
    return '';
}

/** yes/no, oui/non, true/false, 1/0, active/disabled; '' -> fallback; anything else -> undefined. */
function parseBool(value, fallback) {
    const v = String(value ?? '').trim().toLowerCase();
    if (!v) return fallback;
    if (['yes', 'y', 'oui', 'o', 'true', '1', 'active', 'actif', 'enabled', 'eny'].includes(v)) return true;
    if (['no', 'n', 'non', 'false', '0', 'inactive', 'inactif', 'disabled', 'tsia'].includes(v)) return false;
    return undefined;
}

/** "1, 4|7" -> ['1', '4', '7'] (lists inside a cell use , or |) */
const splitList = (value) => String(value ?? '').split(/[,|]/).map(s => s.trim()).filter(Boolean);

/** Positive whole number or null. */
const positiveInt = (value) => (/^\d+$/.test(String(value ?? '').trim()) && Number(value) > 0 ? Number(value) : null);

function summarize(results) {
    const summary = { create: 0, update: 0, error: 0 };
    results.forEach(r => { summary[r.error ? 'error' : r.action] += 1; });
    return summary;
}

/** Row number as the user sees it in a spreadsheet (header is line 1). */
const lineOf = (index) => index + 2;

/** Run `write` for one planned row; a failure is recorded on the row instead of stopping the import. */
async function applyRow(result, write) {
    try {
        await write();
    } catch (err) {
        result.error = `Not saved: ${err.errors ? err.errors.map(e => e.message).join('; ') : err.message}`;
    }
}

/**
 * Express handler around a resource import: { plan(rows, req) -> results[], apply(results, req) }.
 * Each result: { row, action, label, error?, warning?, ...data the apply step needs }.
 */
function importHandler({ plan, apply }) {
    return async (req, res) => {
        try {
            const { rows, error } = normalizeRows(req.body?.rows);
            if (error) return res.status(400).json({ error });
            const results = plan(rows, req);
            const dryRun = req.body?.dryRun !== false;
            // apply() writes the valid rows in order; a row that fails gets its own `error`
            if (!dryRun) await apply(results.filter(r => !r.error), req);
            res.json({
                dryRun,
                summary: summarize(results),
                results: results.map(({ row, action, label, error: rowError, warning }) => ({ row, action, label, error: rowError, warning })),
            });
        } catch (err) {
            console.error('Import failed:', err);
            res.status(500).json({ error: err.message || 'Import failed' });
        }
    };
}

module.exports = { MAX_ROWS, normKey, normalizeRows, cell, parseBool, splitList, positiveInt, summarize, lineOf, applyRow, importHandler };
