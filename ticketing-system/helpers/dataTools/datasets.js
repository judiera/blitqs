/**
 * Data sources of the report builder and of the data exports.
 *
 * A dataset is { key, label, dated, fields, measures, defaultColumns, load(filters, ctx) }:
 *   fields   [{ key, label, type, group?, sort? }]   columns of one row; group: can be grouped on
 *   measures [{ key, label, type, compute(rows) }]  totals of a group of rows
 *   load     -> rows (plain objects keyed by field key)
 * Field types: string | number | minutes | percent | bool | date | datetime (helpers/dataTools/files.js).
 *
 * Dated datasets (tickets, history, wrap-ups, comments) read the database for the date range
 * (filters.from / filters.to, local days, both included); the others are configuration lists read
 * from memory (helpers/memoryStore.js).
 *
 * Times use the same rules as the SLA (helpers/slaHelper.js): wait = creation -> taken by the
 * agent (or -> closing when never taken); service = taken -> closing, minus the time on hold.
 */
const { Op } = require('sequelize');
const db = require('../../models');
const store = require('../memoryStore');
const { calculateTicketSLASync } = require('../slaHelper');
const { localDate } = require('./files');

const MAX_ROWS = 200000;
const STATUS = { 0: 'New', 1: 'Assigned', 2: 'On hold', 3: 'Transferred', 4: 'Closed', 5: 'Cancelled' };
const STATUS_IDS = Object.keys(STATUS).map(Number);
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LANGS = ['fr', 'en', 'mg'];

const pad = (n) => String(n).padStart(2, '0');
const tableName = (model) => {
    const t = model.getTableName();
    return typeof t === 'string' ? t : t.tableName;
};

/* ------------------------------------------------------------------------------------------ */
/* Filters                                                                                     */
/* ------------------------------------------------------------------------------------------ */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const idList = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : String(v).split(','))
    .map(x => Number(x)).filter(Number.isInteger);
const textList = (v) => (Array.isArray(v) ? v : v ? String(v).split(',') : []).map(x => String(x).trim()).filter(Boolean);

/**
 * Checked filters. Dates default to the last 30 days; `to` is included (until 23:59:59.999).
 * Returns { error } when a value is wrong.
 */
function cleanFilters(raw = {}) {
    const today = localDate(new Date());
    const monthAgo = localDate(new Date(Date.now() - 29 * 86400000));
    const from = raw.from || monthAgo;
    const to = raw.to || today;
    if (!DAY.test(from) || !DAY.test(to)) return { error: 'Dates must be written YYYY-MM-DD' };
    if (from > to) return { error: 'The start date is after the end date' };
    const statuses = idList(raw.statuses).filter(s => STATUS_IDS.includes(s));
    const priority = ['yes', 'no'].includes(raw.priority) ? raw.priority : 'all';
    return {
        from,
        to,
        fromDate: new Date(`${from}T00:00:00`),
        toDate: new Date(`${to}T23:59:59.999`),
        services: idList(raw.services),
        agents: idList(raw.agents),
        counters: textList(raw.counters),
        statuses,
        priority,
    };
}

/** The chosen services and everything below them (a folder stands for its sub-services). */
function withDescendants(ids) {
    if (!ids.length) return [];
    const children = new Map();
    store.services.all().forEach(s => {
        const p = s.parent == null ? null : Number(s.parent);
        if (!children.has(p)) children.set(p, []);
        children.get(p).push(Number(s.serviceCode));
    });
    const out = new Set();
    const walk = (id) => {
        if (out.has(id)) return;
        out.add(id);
        (children.get(id) || []).forEach(walk);
    };
    ids.forEach(walk);
    return [...out];
}

/** Sequelize where for Tickets (dates on createdAt). */
function ticketWhere(f) {
    const where = { createdAt: { [Op.between]: [f.fromDate, f.toDate] } };
    if (f.services.length) where.serviceID = { [Op.in]: withDescendants(f.services) };
    if (f.agents.length) where.agentID = { [Op.in]: f.agents };
    if (f.counters.length) where.counterName = { [Op.in]: f.counters };
    if (f.statuses.length) where.statusID = { [Op.in]: f.statuses };
    if (f.priority !== 'all') where.isPriority = f.priority === 'yes';
    return where;
}

/** Same filter as SQL on the alias t (for joins). Returns { sql, params }. */
function ticketSql(f) {
    const parts = ['t.createdAt BETWEEN :fromDate AND :toDate'];
    const params = { fromDate: f.fromDate, toDate: f.toDate };
    if (f.services.length) { parts.push('t.serviceID IN (:services)'); params.services = withDescendants(f.services); }
    if (f.agents.length) { parts.push('t.agentID IN (:agents)'); params.agents = f.agents; }
    if (f.counters.length) { parts.push('t.counterName IN (:counters)'); params.counters = f.counters; }
    if (f.statuses.length) { parts.push('t.statusID IN (:statuses)'); params.statuses = f.statuses; }
    if (f.priority !== 'all') { parts.push('t.isPriority = :priority'); params.priority = f.priority === 'yes'; }
    return { sql: parts.join(' AND '), params };
}

/* ------------------------------------------------------------------------------------------ */
/* Lookups                                                                                     */
/* ------------------------------------------------------------------------------------------ */

function lookups(lang = 'fr') {
    const l = LANGS.includes(lang) ? lang : 'fr';
    const services = new Map(store.services.all().map(s => [Number(s.serviceCode), s]));
    const title = (s) => (s ? s[`title_${l}`] || s.title_fr || s.title_en || s.description || `#${s.serviceCode}` : '');
    const serviceTitle = (id) => (id == null ? '' : services.has(Number(id)) ? title(services.get(Number(id))) : `#${id} (deleted)`);
    const topFolder = (id) => {
        let s = services.get(Number(id));
        const seen = new Set();
        while (s && s.parent != null && services.has(Number(s.parent)) && !seen.has(s.serviceCode)) {
            seen.add(s.serviceCode);
            s = services.get(Number(s.parent));
        }
        return s ? title(s) : '';
    };
    const agents = new Map(store.agents.all().map(a => [Number(a.agentID), a]));
    const agentName = (id) => (id == null ? '' : agents.has(Number(id)) ? agents.get(Number(id)).agentName : `#${id} (deleted)`);
    const slas = new Map(store.slas.all().map(s => [Number(s.slaID), s]));
    const wrapUps = new Map(store.wrapUpCodes.all().map(w => [Number(w.id), w]));
    const counters = new Map(store.counters.all().map(c => [Number(c.id), c]));
    return { lang: l, services, serviceTitle, topFolder, agents, agentName, slas, wrapUps, counters };
}

const wrapUpText = (w) => (w ? [w.N1, w.N2, w.N3].filter(x => x && x !== 'NA').join(' / ') : '');
const parseIds = (raw) => {
    if (Array.isArray(raw)) return raw.map(Number).filter(Number.isFinite);
    try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v.map(Number).filter(Number.isFinite) : []; } catch { return []; }
};

/* ------------------------------------------------------------------------------------------ */
/* Time fields shared by the dated datasets                                                    */
/* ------------------------------------------------------------------------------------------ */

const isoWeek = (d) => {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const year = t.getUTCFullYear();
    const week = Math.ceil(((t - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
    return `${year}-W${pad(week)}`;
};

/** date / month / week / weekday / hour of a moment. */
function timeParts(at) {
    const d = new Date(at);
    return {
        date: localDate(d),
        month: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`,
        week: isoWeek(d),
        weekday: WEEKDAYS[d.getDay()],
        hour: d.getHours(),
    };
}

const weekdaySort = (row) => (new Date(`${row.date}T12:00:00`).getDay() + 6) % 7; // Monday first
const TIME_FIELDS = [
    { key: 'date', label: 'Date', type: 'date', group: true },
    { key: 'week', label: 'Week', type: 'string', group: true },
    { key: 'month', label: 'Month', type: 'string', group: true },
    { key: 'weekday', label: 'Weekday', type: 'string', group: true, sort: weekdaySort },
    { key: 'hour', label: 'Hour', type: 'number', group: true },
];

/* ------------------------------------------------------------------------------------------ */
/* Measures                                                                                    */
/* ------------------------------------------------------------------------------------------ */

const round1 = (n) => Math.round(n * 10) / 10;
const values = (rows, key) => rows.map(r => r[key]).filter(v => typeof v === 'number' && Number.isFinite(v));
const avg = (key) => (rows) => { const v = values(rows, key); return v.length ? round1(v.reduce((a, b) => a + b, 0) / v.length) : null; };
const max = (key) => (rows) => { const v = values(rows, key); return v.length ? round1(Math.max(...v)) : null; };
const sum = (key) => (rows) => round1(values(rows, key).reduce((a, b) => a + b, 0));
const median = (key) => (rows) => {
    const v = values(rows, key).sort((a, b) => a - b);
    if (!v.length) return null;
    const m = Math.floor(v.length / 2);
    return round1(v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2);
};
const countIf = (test) => (rows) => rows.filter(test).length;
/** Share (%) of rows where key is true, among rows where it is true or false (no SLA = not counted). */
const pct = (key) => (rows) => {
    const known = rows.filter(r => r[key] === true || r[key] === false);
    return known.length ? round1(known.filter(r => r[key] === true).length * 100 / known.length) : null;
};
const COUNT = { key: 'count', label: 'Count', type: 'number', compute: (rows) => rows.length };

/* ------------------------------------------------------------------------------------------ */
/* Tickets                                                                                     */
/* ------------------------------------------------------------------------------------------ */

const minutes = (from, to) => (from && to ? Math.max(0, (new Date(to) - new Date(from)) / 60000) : null);

/** One ticket row with its times and SLA results. */
function ticketRow(t, lk, extra = {}) {
    const statusID = Number(t.statusID);
    const finished = statusID === 4 || statusID === 5;
    const end = finished ? new Date(t.updatedAt) : new Date();
    const taken = t.agentID && statusID !== 0 ? new Date(t.assignedAt || t.updatedAt) : null;
    const holdMin = (Number(t.holdSeconds) || 0) / 60
        + (t.holdStartedAt ? Math.max(0, (end - new Date(t.holdStartedAt)) / 60000) : 0);
    const wait = minutes(t.createdAt, taken || end);
    const service = taken ? Math.max(0, minutes(taken, end) - holdMin) : null;
    const sla = calculateTicketSLASync(t);
    const service0 = lk.services.get(Number(t.serviceID));
    const slaRow = service0 && service0.slaID != null ? lk.slas.get(Number(service0.slaID)) : null;
    return {
        id: t.id,
        label: t.label || String(t.number),
        number: t.number,
        prefix: t.prefix || '',
        ...timeParts(t.createdAt),
        createdAt: new Date(t.createdAt),
        service: lk.serviceTitle(t.serviceID),
        serviceCode: t.serviceID,
        folder: lk.topFolder(t.serviceID),
        agent: lk.agentName(t.agentID),
        counter: t.counterName || '',
        status: STATUS[statusID] || String(statusID),
        priority: !!t.isPriority,
        assignedAt: taken,
        closedAt: finished ? end : null,
        waitMin: wait === null ? null : round1(wait),
        serviceMin: service === null ? null : round1(service),
        holdMin: taken ? round1(holdMin) : null,
        totalMin: finished ? round1(minutes(t.createdAt, end)) : null,
        sla: slaRow ? slaRow.slaName : '',
        waitSlaMet: sla.hasSLA ? !sla.isWaitingSLABreached : null,
        serviceSlaMet: sla.hasSLA && sla.isAssigned ? !sla.isResolvingSLABreached : null,
        transfers: extra.transfers || 0,
        wrapUps: extra.wrapUps || '',
        closed: statusID === 4,
        cancelled: statusID === 5,
    };
}

async function loadTickets(f, lk) {
    const tickets = await db.Ticket.findAll({ where: ticketWhere(f), raw: true, order: [['createdAt', 'ASC'], ['id', 'ASC']], limit: MAX_ROWS + 1 });
    const truncated = tickets.length > MAX_ROWS;
    if (truncated) tickets.length = MAX_ROWS;

    // Transfers and wrap-up codes of these tickets, in two queries over the same range
    const { sql, params } = ticketSql(f);
    const T = tableName(db.Ticket);
    const [transfers, wraps] = await Promise.all([
        db.sequelize.query(
            `SELECT h.ticketID, COUNT(*) AS n FROM \`${tableName(db.TicketHistory)}\` h JOIN \`${T}\` t ON t.id = h.ticketID
             WHERE ${sql} AND ((h.statusID = 3 AND h.message = 'STATUS UPDATE') OR h.message LIKE 'SERVICE CHANGED%') GROUP BY h.ticketID`,
            { replacements: params, type: db.Sequelize.QueryTypes.SELECT }),
        db.sequelize.query(
            `SELECT w.ticketID, w.wrapUpCodeID FROM \`${tableName(db.TicketWrapUpCode)}\` w JOIN \`${T}\` t ON t.id = w.ticketID
             WHERE ${sql} ORDER BY w.id`,
            { replacements: params, type: db.Sequelize.QueryTypes.SELECT }),
    ]);
    const transferMap = new Map(transfers.map(r => [Number(r.ticketID), Number(r.n)]));
    const wrapMap = new Map();
    wraps.forEach(r => {
        const list = wrapMap.get(Number(r.ticketID)) || [];
        list.push(wrapUpText(lk.wrapUps.get(Number(r.wrapUpCodeID))) || `#${r.wrapUpCodeID}`);
        wrapMap.set(Number(r.ticketID), list);
    });
    const rows = tickets.map(t => ticketRow(t, lk, { transfers: transferMap.get(t.id), wrapUps: (wrapMap.get(t.id) || []).join(', ') }));
    return { rows, truncated };
}

const TICKETS = {
    key: 'tickets',
    label: 'Tickets',
    description: 'One line per ticket taken at the kiosk: service, agent, counter, wait and service times, SLA.',
    dated: true,
    fields: [
        { key: 'id', label: 'Ticket ID', type: 'number' },
        { key: 'label', label: 'Ticket', type: 'string' },
        { key: 'number', label: 'Number', type: 'number' },
        { key: 'prefix', label: 'Prefix', type: 'string', group: true },
        ...TIME_FIELDS,
        { key: 'createdAt', label: 'Taken at', type: 'datetime' },
        { key: 'folder', label: 'Service group', type: 'string', group: true },
        { key: 'service', label: 'Service', type: 'string', group: true },
        { key: 'serviceCode', label: 'Service code', type: 'number' },
        { key: 'agent', label: 'Agent', type: 'string', group: true },
        { key: 'counter', label: 'Counter', type: 'string', group: true },
        { key: 'status', label: 'Status', type: 'string', group: true },
        { key: 'priority', label: 'Priority', type: 'bool', group: true },
        { key: 'assignedAt', label: 'Called at', type: 'datetime' },
        { key: 'closedAt', label: 'Finished at', type: 'datetime' },
        { key: 'waitMin', label: 'Wait (min)', type: 'minutes' },
        { key: 'serviceMin', label: 'Service (min)', type: 'minutes' },
        { key: 'holdMin', label: 'On hold (min)', type: 'minutes' },
        { key: 'totalMin', label: 'Total (min)', type: 'minutes' },
        { key: 'sla', label: 'SLA', type: 'string', group: true },
        { key: 'waitSlaMet', label: 'Wait within SLA', type: 'bool', group: true },
        { key: 'serviceSlaMet', label: 'Service within SLA', type: 'bool', group: true },
        { key: 'transfers', label: 'Transfers', type: 'number' },
        { key: 'wrapUps', label: 'Wrap-up codes', type: 'string' },
    ],
    defaultColumns: ['label', 'createdAt', 'service', 'agent', 'counter', 'status', 'waitMin', 'serviceMin'],
    measures: [
        COUNT,
        { key: 'closed', label: 'Served', type: 'number', compute: countIf(r => r.closed) },
        { key: 'cancelled', label: 'Cancelled', type: 'number', compute: countIf(r => r.cancelled) },
        { key: 'open', label: 'Still open', type: 'number', compute: countIf(r => !r.closed && !r.cancelled) },
        { key: 'priorityCount', label: 'Priority tickets', type: 'number', compute: countIf(r => r.priority) },
        { key: 'avgWait', label: 'Avg wait (min)', type: 'minutes', compute: avg('waitMin') },
        { key: 'medianWait', label: 'Median wait (min)', type: 'minutes', compute: median('waitMin') },
        { key: 'maxWait', label: 'Max wait (min)', type: 'minutes', compute: max('waitMin') },
        { key: 'avgService', label: 'Avg service (min)', type: 'minutes', compute: avg('serviceMin') },
        { key: 'maxService', label: 'Max service (min)', type: 'minutes', compute: max('serviceMin') },
        { key: 'sumService', label: 'Total service (min)', type: 'minutes', compute: sum('serviceMin') },
        { key: 'avgHold', label: 'Avg on hold (min)', type: 'minutes', compute: avg('holdMin') },
        { key: 'waitSlaPct', label: 'Wait within SLA', type: 'percent', compute: pct('waitSlaMet') },
        { key: 'serviceSlaPct', label: 'Service within SLA', type: 'percent', compute: pct('serviceSlaMet') },
        { key: 'transfers', label: 'Transfers', type: 'number', compute: (rows) => sum('transfers')(rows) },
    ],
    load: loadTickets,
};

/* ------------------------------------------------------------------------------------------ */
/* Ticket history, wrap-up codes used, comments                                                */
/* ------------------------------------------------------------------------------------------ */

async function joinedRows(model, f, columns, order = 'x.createdAt, x.id') {
    const { sql, params } = ticketSql(f);
    const rows = await db.sequelize.query(
        `SELECT ${columns}, t.id AS tID, t.number AS tNumber, t.label AS tLabel, t.serviceID AS tService, t.agentID AS tAgent, t.counterName AS tCounter
         FROM \`${tableName(model)}\` x JOIN \`${tableName(db.Ticket)}\` t ON t.id = x.ticketID
         WHERE ${sql} ORDER BY ${order} LIMIT ${MAX_ROWS + 1}`,
        { replacements: params, type: db.Sequelize.QueryTypes.SELECT });
    const truncated = rows.length > MAX_ROWS;
    if (truncated) rows.length = MAX_ROWS;
    return { rows, truncated };
}

const ticketRef = (r) => r.tLabel || String(r.tNumber);

/** History message (helpers/logHistory.js callers) -> event name. */
function eventName(message, statusID) {
    const m = String(message || '').toUpperCase();
    if (m === 'CREATE') return 'Created';
    if (m === 'ASSIGN') return 'Taken by an agent';
    if (m === 'SCREEN CALL') return 'Called on screen';
    if (m === 'SHOWED') return 'Shown on screen';
    if (m === 'REQUEUE') return 'Back to the queue';
    if (m.startsWith('SERVICE CHANGED')) return 'Service changed';
    if (m === 'RESET') return 'Cancelled by a reset';
    return `Status: ${STATUS[Number(statusID)] || statusID}`;
}

const HISTORY = {
    key: 'history',
    label: 'Ticket events',
    description: 'Every status change of the tickets taken in the period (called, on hold, transferred, closed...).',
    dated: true,
    fields: [
        ...TIME_FIELDS,
        { key: 'at', label: 'At', type: 'datetime' },
        { key: 'ticket', label: 'Ticket', type: 'string' },
        { key: 'ticketId', label: 'Ticket ID', type: 'number' },
        { key: 'event', label: 'Event', type: 'string', group: true },
        { key: 'status', label: 'Status after', type: 'string', group: true },
        { key: 'agent', label: 'Agent', type: 'string', group: true },
        { key: 'service', label: 'Ticket service (now)', type: 'string', group: true },
        { key: 'newService', label: 'Service at that moment', type: 'string', group: true },
        { key: 'message', label: 'Message', type: 'string' },
    ],
    defaultColumns: ['at', 'ticket', 'event', 'status', 'agent', 'newService'],
    measures: [COUNT],
    async load(f, lk) {
        const { rows, truncated } = await joinedRows(db.TicketHistory, f, 'x.id, x.statusID, x.agentID, x.newServiceID, x.message, x.createdAt');
        return {
            truncated,
            rows: rows.map(r => ({
                ...timeParts(r.createdAt),
                at: new Date(r.createdAt),
                ticket: ticketRef(r),
                ticketId: r.tID,
                event: eventName(r.message, r.statusID),
                status: STATUS[Number(r.statusID)] || String(r.statusID),
                agent: lk.agentName(r.agentID),
                service: lk.serviceTitle(r.tService),
                newService: r.newServiceID ? lk.serviceTitle(r.newServiceID) : '',
                message: r.message || '',
            })),
        };
    },
};

const WRAPUPS = {
    key: 'wrapUps',
    label: 'Wrap-up codes used',
    description: 'One line per wrap-up code put on a ticket of the period.',
    dated: true,
    fields: [
        ...TIME_FIELDS,
        { key: 'ticket', label: 'Ticket', type: 'string' },
        { key: 'ticketId', label: 'Ticket ID', type: 'number' },
        { key: 'code', label: 'Wrap-up code', type: 'string', group: true },
        { key: 'n1', label: 'Level 1', type: 'string', group: true },
        { key: 'n2', label: 'Level 2', type: 'string', group: true },
        { key: 'n3', label: 'Level 3', type: 'string', group: true },
        { key: 'service', label: 'Service', type: 'string', group: true },
        { key: 'agent', label: 'Agent', type: 'string', group: true },
        { key: 'counter', label: 'Counter', type: 'string', group: true },
    ],
    defaultColumns: ['date', 'ticket', 'code', 'service', 'agent'],
    measures: [COUNT],
    async load(f, lk) {
        // Ticket wrap-up links only keep createdAt: the ticket's date is used
        const { rows, truncated } = await joinedRows(db.TicketWrapUpCode, f, 'x.id, x.wrapUpCodeID, t.createdAt', 't.createdAt, x.id');
        return {
            truncated,
            rows: rows.map(r => {
                const w = lk.wrapUps.get(Number(r.wrapUpCodeID));
                return {
                    ...timeParts(r.createdAt),
                    ticket: ticketRef(r),
                    ticketId: r.tID,
                    code: wrapUpText(w) || `#${r.wrapUpCodeID}`,
                    n1: w ? w.N1 : '',
                    n2: w ? w.N2 : '',
                    n3: w ? w.N3 : '',
                    service: lk.serviceTitle(r.tService),
                    agent: lk.agentName(r.tAgent),
                    counter: r.tCounter || '',
                };
            }),
        };
    },
};

const COMMENTS = {
    key: 'comments',
    label: 'Ticket comments',
    description: 'Comments written by agents on the tickets of the period.',
    dated: true,
    fields: [
        ...TIME_FIELDS,
        { key: 'at', label: 'At', type: 'datetime' },
        { key: 'ticket', label: 'Ticket', type: 'string' },
        { key: 'ticketId', label: 'Ticket ID', type: 'number' },
        { key: 'agent', label: 'Agent', type: 'string', group: true },
        { key: 'service', label: 'Service', type: 'string', group: true },
        { key: 'text', label: 'Comment', type: 'string' },
    ],
    defaultColumns: ['at', 'ticket', 'agent', 'text'],
    measures: [COUNT],
    async load(f, lk) {
        const { rows, truncated } = await joinedRows(db.TicketComment, f, 'x.id, x.agentID, x.text, x.createdAt');
        return {
            truncated,
            rows: rows.map(r => ({
                ...timeParts(r.createdAt),
                at: new Date(r.createdAt),
                ticket: ticketRef(r),
                ticketId: r.tID,
                agent: lk.agentName(r.agentID),
                service: lk.serviceTitle(r.tService),
                text: r.text || '',
            })),
        };
    },
};

/* ------------------------------------------------------------------------------------------ */
/* Configuration lists (from memory)                                                           */
/* ------------------------------------------------------------------------------------------ */

const list = (def) => ({ dated: false, measures: [COUNT], ...def, load: async (f, lk) => ({ rows: def.rows(lk), truncated: false }) });

const SERVICES = list({
    key: 'services',
    label: 'Services',
    description: 'The service tree as set up in Services.',
    fields: [
        { key: 'code', label: 'Code', type: 'number' },
        { key: 'title_fr', label: 'Title FR', type: 'string' },
        { key: 'title_en', label: 'Title EN', type: 'string' },
        { key: 'title_mg', label: 'Title MG', type: 'string' },
        { key: 'parent', label: 'Parent code', type: 'number' },
        { key: 'parentTitle', label: 'Parent', type: 'string', group: true },
        { key: 'folder', label: 'Service group', type: 'string', group: true },
        { key: 'isFolder', label: 'Folder', type: 'bool', group: true },
        { key: 'prefix', label: 'Prefix', type: 'string', group: true },
        { key: 'sla', label: 'SLA', type: 'string', group: true },
    ],
    defaultColumns: ['code', 'title_fr', 'title_en', 'parentTitle', 'prefix', 'sla'],
    rows: (lk) => [...lk.services.values()].sort((a, b) => a.serviceCode - b.serviceCode).map(s => ({
        code: s.serviceCode,
        title_fr: s.title_fr || '',
        title_en: s.title_en || '',
        title_mg: s.title_mg || '',
        parent: s.parent ?? null,
        parentTitle: s.parent != null ? lk.serviceTitle(s.parent) : '',
        folder: lk.topFolder(s.serviceCode),
        isFolder: s.hasChild === 'yes',
        prefix: s.prefix || '',
        sla: s.slaID != null && lk.slas.has(Number(s.slaID)) ? lk.slas.get(Number(s.slaID)).slaName : '',
    })),
});

const AGENTS = list({
    key: 'agents',
    label: 'Agents',
    description: 'User accounts: role, counter, services served (passwords are never exported).',
    fields: [
        { key: 'id', label: 'ID', type: 'number' },
        { key: 'name', label: 'Name', type: 'string' },
        { key: 'role', label: 'Role', type: 'string', group: true },
        { key: 'counter', label: 'Counter', type: 'string', group: true },
        { key: 'services', label: 'Services', type: 'string' },
        { key: 'serviceCount', label: 'Number of services', type: 'number' },
        { key: 'priorityServices', label: 'Priority services', type: 'string' },
        { key: 'allowedCounters', label: 'Allowed counters', type: 'string' },
        { key: 'priorityAsRegular', label: 'Priority treated as regular', type: 'bool', group: true },
    ],
    defaultColumns: ['id', 'name', 'role', 'counter', 'services'],
    rows: (lk) => [...lk.agents.values()].sort((a, b) => a.agentID - b.agentID).map(a => {
        const svc = parseIds(a.serviceCodeList);
        const prio = parseIds(a.priorityServiceCodeList);
        const allowed = parseIds(a.allowedCounters);
        const counter = a.counterID != null && lk.counters.has(Number(a.counterID)) ? lk.counters.get(Number(a.counterID)).name : '';
        return {
            id: a.agentID,
            name: a.agentName,
            role: a.role || '',
            counter,
            services: svc.map(lk.serviceTitle).join(', '),
            serviceCount: svc.length,
            priorityServices: prio.map(lk.serviceTitle).join(', '),
            allowedCounters: allowed.map(id => (lk.counters.has(id) ? lk.counters.get(id).name : `#${id}`)).join(', '),
            priorityAsRegular: a.treatPriorityAsRegular === 'yes',
        };
    }),
});

const COUNTERS = list({
    key: 'counters',
    label: 'Counters',
    description: 'Counters (desks) and the screens that show their calls.',
    fields: [
        { key: 'id', label: 'ID', type: 'number' },
        { key: 'name', label: 'Name', type: 'string' },
        { key: 'screens', label: 'Screens', type: 'string', group: true },
        { key: 'active', label: 'Active', type: 'bool', group: true },
        { key: 'agents', label: 'Agents at this counter', type: 'string' },
    ],
    defaultColumns: ['id', 'name', 'screens', 'active', 'agents'],
    rows: (lk) => [...lk.counters.values()].map(c => ({
        id: c.id,
        name: c.name,
        screens: c.screenID || 'all',
        active: c.isActive !== false && c.isActive !== 0,
        agents: [...lk.agents.values()].filter(a => Number(a.counterID) === Number(c.id)).map(a => a.agentName).join(', '),
    })),
});

const WRAPUP_CODES = list({
    key: 'wrapUpCodes',
    label: 'Wrap-up codes',
    description: 'The list of wrap-up codes.',
    fields: [
        { key: 'id', label: 'ID', type: 'number' },
        { key: 'n1', label: 'Level 1', type: 'string', group: true },
        { key: 'n2', label: 'Level 2', type: 'string', group: true },
        { key: 'n3', label: 'Level 3', type: 'string' },
        { key: 'active', label: 'Active', type: 'bool', group: true },
    ],
    defaultColumns: ['id', 'n1', 'n2', 'n3', 'active'],
    rows: (lk) => [...lk.wrapUps.values()].sort((a, b) => a.id - b.id).map(w => ({
        id: w.id, n1: w.N1, n2: w.N2, n3: w.N3, active: w.isActive !== false && w.isActive !== 0,
    })),
});

const SLAS = list({
    key: 'slas',
    label: 'SLA profiles',
    description: 'Target times per SLA profile.',
    fields: [
        { key: 'id', label: 'ID', type: 'number' },
        { key: 'name', label: 'Name', type: 'string' },
        { key: 'wait', label: 'Max wait (min)', type: 'number' },
        { key: 'serviceRegular', label: 'Max service, regular (min)', type: 'number' },
        { key: 'servicePriority', label: 'Max service, priority (min)', type: 'number' },
        { key: 'services', label: 'Services using it', type: 'number' },
    ],
    defaultColumns: ['id', 'name', 'wait', 'serviceRegular', 'servicePriority', 'services'],
    rows: (lk) => [...lk.slas.values()].sort((a, b) => a.slaID - b.slaID).map(s => ({
        id: s.slaID,
        name: s.slaName,
        wait: s.maxWaitingTime,
        serviceRegular: s.maxResolvingTimeRegular,
        servicePriority: s.maxResolvingTimePriority,
        services: [...lk.services.values()].filter(x => Number(x.slaID) === Number(s.slaID)).length,
    })),
});

const TOKENS = list({
    key: 'tokens',
    label: 'Tokens',
    description: 'Pre-printed tokens (token mode).',
    fields: [
        { key: 'number', label: 'Number', type: 'number' },
        { key: 'active', label: 'Active', type: 'bool', group: true },
        { key: 'note', label: 'Note', type: 'string' },
    ],
    defaultColumns: ['number', 'active', 'note'],
    rows: () => store.tokens.all().map(t => ({ number: t.number, active: t.isActive !== false && t.isActive !== 0, note: t.note || '' })),
});

const DATASETS = [TICKETS, HISTORY, WRAPUPS, COMMENTS, SERVICES, AGENTS, COUNTERS, WRAPUP_CODES, SLAS, TOKENS];
const byKey = new Map(DATASETS.map(d => [d.key, d]));

/** Field / measure lists for the admin (no functions). */
function describe() {
    return DATASETS.map(d => ({
        key: d.key,
        label: d.label,
        description: d.description,
        dated: d.dated,
        fields: d.fields.map(({ key, label, type, group }) => ({ key, label, type, group: !!group })),
        measures: d.measures.map(({ key, label, type }) => ({ key, label, type })),
        defaultColumns: d.defaultColumns,
    }));
}

module.exports = { DATASETS, byKey, describe, cleanFilters, lookups, STATUS, MAX_ROWS };
