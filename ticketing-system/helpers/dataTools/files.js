/**
 * Report / export files: CSV (same conventions as the admin's CSV imports: ";" separator, UTF-8
 * with a BOM so Excel shows accents, formula-looking text prefixed with ') and Excel (.xlsx, one
 * sheet per table, typed cells: numbers stay numbers, dates stay dates).
 *
 * A table is { name, columns: [{ key, label, type }], rows: [{ key: value }], totals? }.
 * Types: string | number | minutes | percent | bool | date | datetime.
 */
const ExcelJS = require('exceljs');

const SEPARATOR = ';';
const FORMULA = /^[=+\-@]/;

const pad = (n) => String(n).padStart(2, '0');
const isDate = (v) => v instanceof Date && !Number.isNaN(v.getTime());
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localDateTime = (d) => `${localDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

/** Value as text (CSV cell / preview): dates in server local time, booleans yes/no, minutes with 1 decimal. */
function textOf(value, type) {
    if (value === null || value === undefined || value === '') return '';
    if (type === 'bool') return value ? 'yes' : 'no';
    if (type === 'date' && isDate(value)) return localDate(value);
    if (isDate(value)) return localDateTime(value);
    if (type === 'minutes' && typeof value === 'number') return value.toFixed(1);
    if (type === 'percent' && typeof value === 'number') return `${value.toFixed(1)}`;
    return String(value);
}

const quote = (raw) => {
    const s = FORMULA.test(raw) && !/^-?\d+([.,]\d+)?$/.test(raw) ? `'${raw}` : raw;
    return /[";\r\n,]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const headerOf = (c) => (c.type === 'percent' ? `${c.label} (%)` : c.label);

/** One table -> CSV text (with BOM). Totals, if any, go in a last "Total" row. */
function toCsv(table) {
    const { columns, rows, totals } = table;
    const lines = [columns.map(c => quote(headerOf(c))).join(SEPARATOR)];
    const line = (r) => columns.map(c => quote(textOf(r[c.key], c.type))).join(SEPARATOR);
    rows.forEach(r => lines.push(line(r)));
    if (totals) lines.push(line(totals));
    return `\ufeff${lines.join('\r\n')}\r\n`;
}

const NUM_FMT = { minutes: '0.0', percent: '0.0', number: '0', date: 'yyyy-mm-dd', datetime: 'yyyy-mm-dd hh:mm:ss' };

/** Excel sheet names: 31 chars, no []:*?/\ , unique. */
function sheetName(name, used) {
    const base = String(name || 'Sheet').replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Sheet';
    let n = base;
    for (let i = 2; used.has(n.toLowerCase()); i += 1) n = `${base.slice(0, 28)} ${i}`;
    used.add(n.toLowerCase());
    return n;
}

const cellValue = (v, type) => {
    if (v === null || v === undefined || v === '') return null;
    if (type === 'bool') return v ? 'yes' : 'no';
    // Excel dates have no time zone: write the server's local time (what the screens and CSV show)
    if (isDate(v)) return new Date(v.getTime() - v.getTimezoneOffset() * 60000);
    if (['number', 'minutes', 'percent'].includes(type) && typeof v === 'number') return v;
    return String(v);
};

/**
 * Tables -> .xlsx buffer, one sheet each. info: optional [label, value] lines for a first "Report"
 * sheet. Written with the streaming writer: tens of thousands of lines take seconds, not minutes.
 */
async function toXlsx(tables, { info } = {}) {
    const { PassThrough } = require('stream');
    const stream = new PassThrough();
    const chunks = [];
    stream.on('data', (c) => chunks.push(c));
    const done = new Promise((resolve, reject) => { stream.on('end', resolve); stream.on('error', reject); });
    const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream, useStyles: true, useSharedStrings: false });
    wb.creator = 'BlitQS';
    wb.created = new Date();
    const used = new Set();

    if (info && info.length) {
        const ws = wb.addWorksheet(sheetName('Report', used));
        ws.columns = [{ width: 22 }, { width: 70 }];
        info.forEach(([k, v]) => {
            const row = ws.addRow([k, v]);
            row.getCell(1).font = { bold: true };
            row.commit();
        });
        ws.commit();
    }

    for (const table of tables) {
        const ws = wb.addWorksheet(sheetName(table.name, used), { views: [{ state: 'frozen', ySplit: 1 }] });
        // Widths from the header and the first lines (columns must be set before the rows)
        ws.columns = table.columns.map(c => {
            let width = Math.max(10, headerOf(c).length + 2, c.type === 'datetime' ? 20 : 0, c.type === 'date' ? 12 : 0);
            if (c.type === 'string') {
                for (const r of table.rows.slice(0, 300)) width = Math.max(width, String(r[c.key] ?? '').length + 2);
            }
            return { key: c.key, width: Math.min(60, width), style: NUM_FMT[c.type] ? { numFmt: NUM_FMT[c.type] } : {} };
        });
        if (table.rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: table.columns.length } };
        const header = ws.addRow(table.columns.map(headerOf));
        header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F5FBF' } };
        header.commit();
        const add = (r) => ws.addRow(table.columns.map(c => cellValue(r[c.key], c.type)));
        table.rows.forEach(r => add(r).commit());
        if (table.totals) {
            const t = add(table.totals);
            t.font = { bold: true };
            t.commit();
        }
        ws.commit();
    }
    if (!tables.length && !(info && info.length)) wb.addWorksheet('Empty').commit();
    await wb.commit();
    await done;
    return Buffer.concat(chunks);
}

/** "tickets_2026-12-09.xlsx" (name made safe for a file name). */
function fileName(name, ext) {
    const safe = String(name || 'export').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'export';
    return `${safe}_${localDate(new Date())}.${ext}`;
}

/** Sends a file download. */
function sendFile(res, buffer, name, type) {
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    res.send(buffer);
}

const TYPES = {
    csv: 'text/csv; charset=utf-8',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    zip: 'application/zip',
};

module.exports = { toCsv, toXlsx, textOf, fileName, sendFile, TYPES, localDate, localDateTime };
