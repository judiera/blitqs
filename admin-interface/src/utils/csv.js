/**
 * CSV for the bulk imports / exports (services, wrap-up codes, agents).
 *
 * Files are written with ";" (what French Excel expects), UTF-8 with a BOM so Excel shows
 * accents. Reading accepts ";", "," or tab separators, quoted cells, and both UTF-8 and the
 * Windows-1252 encoding Excel uses for "CSV (séparateur : point-virgule)".
 */

const SEPARATOR = ';';

/** File -> text, UTF-8 first, else Windows-1252. */
export async function readCsvFile(file) {
  const buffer = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

/** Most frequent of ; , tab in the header line (outside quotes). */
function detectSeparator(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const counts = { ';': 0, ',': 0, '\t': 0 };
  let quoted = false;
  for (const ch of firstLine) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch in counts) counts[ch] += 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0
    ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
    : SEPARATOR;
}

/** Text -> array of rows (arrays of cells). RFC 4180 quoting; blank lines are dropped. */
export function parseCsvRows(text) {
  const src = text.replace(/^﻿/, '');
  const sep = detectSeparator(src);
  const rows = [];
  let row = [];
  let cellText = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cellText += '"'; i += 1; } else quoted = false;
      } else cellText += ch;
    } else if (ch === '"' && cellText === '') {
      quoted = true;
    } else if (ch === sep) {
      row.push(cellText); cellText = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cellText); cellText = '';
      rows.push(row); row = [];
    } else cellText += ch;
  }
  if (cellText !== '' || row.length) { row.push(cellText); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

/** Text -> { headers, rows: [{ header: value }] } (the first line holds the headers). */
export function parseCsv(text) {
  const [head = [], ...body] = parseCsvRows(text);
  const headers = head.map(h => h.trim());
  const rows = body.map(cells => Object.fromEntries(headers.map((h, i) => [h, unguard((cells[i] ?? '').trim())])));
  return { headers, rows };
}

// A cell starting with = + - @ would run as a formula in Excel: exports prefix it with ' and
// imports remove that prefix again.
const FORMULA = /^[=+\-@]/;
const unguard = (s) => (s.startsWith("'") && FORMULA.test(s.slice(1)) ? s.slice(1) : s);

const quote = (value) => {
  const raw = value === null || value === undefined ? '' : String(value);
  const s = FORMULA.test(raw) && !/^-?\d+([.,]\d+)?$/.test(raw) ? `'${raw}` : raw;
  return /[";\r\n,]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** headers + rows (arrays or objects keyed by header) -> CSV text with BOM. */
export function toCsv(headers, rows) {
  const lines = [headers.map(quote).join(SEPARATOR)];
  rows.forEach(r => {
    const cells = Array.isArray(r) ? r : headers.map(h => r[h]);
    lines.push(cells.map(quote).join(SEPARATOR));
  });
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function downloadCsv(filename, text) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "services_2026-12-07.csv" */
export const datedName = (prefix) => `${prefix}_${new Date().toISOString().slice(0, 10)}.csv`;
