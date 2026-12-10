/**
 * In-memory mirror of the database, so API reads do not hit MySQL.
 *
 * - Reference tables (services, SLAs, agents, counters, preferences, ...) are mirrored
 *   entirely. They are small and rarely change.
 * - Tickets: the "working set" is mirrored. It holds every ticket created or updated since
 *   local midnight, every ticket still open (NEW / ASSIGNED / HOLD / TRANSFERRED) and every
 *   ticket currently shown on a screen. Older history (reports with a past date range) is
 *   still read from the database.
 *
 * Freshness: Sequelize hooks on every model update the mirror on each write made through
 * the models (instance save/destroy, Model.update/destroy/bulkCreate/upsert). A hook is
 * awaited by Sequelize, so once `await x.save()` returns, memory already holds the change.
 * Writes done outside this process (manual SQL, resetAdminPassword.js while the server
 * runs) are not seen: call POST /system/cache/reload, or set MEMORY_RESYNC_MINUTES.
 *
 * Everything returned to callers is a copy: mutating it never changes the mirror.
 */
const { Op } = require('sequelize');
const db = require('../models');

const TICKET_OPEN_STATUSES = [0, 1, 2, 3]; // NEW, ASSIGNED, HOLD, TRANSFERRED
const TICKET_STATUS_CLOSED = 4;

const copy = (value) => structuredClone(value);

const startOfToday = () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
};

/** MySQL DATETIME has no fractional seconds and rounds them: mirror what the DB stores. */
const roundDate = (v) => (v instanceof Date ? new Date(Math.round(v.getTime() / 1000) * 1000) : v);

/** Plain row with only the model's own columns (getters applied, associations dropped). */
function toRow(model, instance) {
    const plain = instance.get({ plain: true });
    const row = {};
    for (const key of Object.keys(model.rawAttributes)) {
        if (key in plain) row[key] = roundDate(plain[key]);
    }
    return row;
}

/** Tests only: instance with defaults and setters applied, keeping given timestamps (build drops them). */
function buildForSeed(model, values) {
    const instance = model.build(values, { isNewRecord: false });
    ['createdAt', 'updatedAt'].forEach(k => { if (k in values) instance.dataValues[k] = values[k]; });
    return instance;
}

/** Sequelize passes `options` as the last hook argument. */
const hookOptions = (args) => args[args.length - 1] || {};

/** Run fn now, or after commit when the write is inside a transaction. */
function afterWrite(options, fn) {
    if (options && options.transaction && typeof options.transaction.afterCommit === 'function') {
        options.transaction.afterCommit(() => fn().catch(err => console.error('[MemoryStore] post-commit refresh failed:', err)));
        return undefined;
    }
    return fn();
}

/* ------------------------------------------------------------------------------------------ */
/* Change events, used to drop derived values (see memo)                                       */
/* ------------------------------------------------------------------------------------------ */

const listeners = new Map(); // event -> Set<fn>
function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
}
function emit(event, payload) {
    (listeners.get(event) || []).forEach(fn => {
        try { fn(payload); } catch (err) { console.error(`[MemoryStore] listener for ${event} failed:`, err); }
    });
}

/* ------------------------------------------------------------------------------------------ */
/* Whole-table mirror                                                                          */
/* ------------------------------------------------------------------------------------------ */

class TableMirror {
    /**
     * @param {string} name event name emitted after each refresh
     * @param {object} model Sequelize model
     * @param {object} [opts]
     * @param {Function} [opts.sort] comparator for all()
     */
    constructor(name, model, { sort } = {}) {
        this.name = name;
        this.model = model;
        this.pk = model.primaryKeyAttribute;
        this.sort = sort || ((a, b) => (a[this.pk] > b[this.pk] ? 1 : a[this.pk] < b[this.pk] ? -1 : 0));
        this.rows = new Map();
        this.list = [];
        this.loaded = false;
        this._loading = null;
        this._again = false;
        this.attachHooks();
    }

    async load() {
        const instances = await this.model.findAll();
        const rows = instances.map(i => toRow(this.model, i));
        rows.sort(this.sort);
        this.rows = new Map(rows.map(r => [r[this.pk], r]));
        this.list = rows;
        this.loaded = true;
        emit(this.name);
    }

    /** Reload, coalescing overlapping calls (a change during a load triggers one more load). */
    refresh() {
        if (this._loading) {
            this._again = true;
            return this._loading;
        }
        this._loading = (async () => {
            do {
                this._again = false;
                await this.load();
            } while (this._again);
        })().finally(() => { this._loading = null; });
        return this._loading;
    }

    attachHooks() {
        const handler = (...args) => {
            if (!this.loaded) return undefined; // before init (sync / seed): init loads everything
            return afterWrite(hookOptions(args), () => this.refresh());
        };
        ['afterCreate', 'afterUpdate', 'afterDestroy', 'afterRestore', 'afterUpsert',
            'afterBulkCreate', 'afterBulkUpdate', 'afterBulkDestroy', 'afterBulkRestore']
            .forEach(hook => this.model.addHook(hook, `memoryStore:${this.name}`, handler));
    }

    /** Row by primary key (accepts "3" or 3), or null. */
    get(id) {
        if (id === undefined || id === null) return null;
        const row = this.rows.get(id) ?? this.rows.get(Number(id)) ?? this.rows.get(String(id));
        return row ? copy(row) : null;
    }

    has(id) {
        return this.get(id) !== null;
    }

    all() {
        return copy(this.list);
    }

    filter(predicate) {
        return copy(this.list.filter(predicate));
    }

    find(predicate) {
        const row = this.list.find(predicate);
        return row ? copy(row) : null;
    }

    /** Tests only: replace the content without a database. */
    seed(values = []) {
        const rows = values.map(v => toRow(this.model, buildForSeed(this.model, v)));
        rows.sort(this.sort);
        this.rows = new Map(rows.map(r => [r[this.pk], r]));
        this.list = rows;
        this.loaded = true;
        emit(this.name);
    }
}

/* ------------------------------------------------------------------------------------------ */
/* Ticket working set                                                                          */
/* ------------------------------------------------------------------------------------------ */

class TicketMirror {
    constructor(model) {
        this.name = 'Ticket';
        this.model = model;
        this.rows = new Map();
        this.dayStart = startOfToday();
        this.loaded = false;
        this._loading = null;
        this._again = false;
        this.attachHooks();
    }

    inScope(row) {
        const day = this.dayStart.getTime();
        return (row.createdAt && new Date(row.createdAt).getTime() >= day)
            || (row.updatedAt && new Date(row.updatedAt).getTime() >= day)
            || TICKET_OPEN_STATUSES.includes(Number(row.statusID))
            || Number(row.showingLabel) === 1;
    }

    async load() {
        this.dayStart = startOfToday();
        const instances = await this.model.findAll({
            where: {
                [Op.or]: [
                    { createdAt: { [Op.gte]: this.dayStart } },
                    { updatedAt: { [Op.gte]: this.dayStart } },
                    { statusID: { [Op.in]: TICKET_OPEN_STATUSES } },
                    { showingLabel: 1 },
                ],
            },
        });
        this.rows = new Map(instances.map(i => [i.id, toRow(this.model, i)]));
        this.loaded = true;
        emit('Ticket:reload');
        emit('Ticket:status');
    }

    refresh() {
        if (this._loading) {
            this._again = true;
            return this._loading;
        }
        this._loading = (async () => {
            do {
                this._again = false;
                await this.load();
            } while (this._again);
        })().finally(() => { this._loading = null; });
        return this._loading;
    }

    /** At the first access after midnight, drop rows that left the working set. */
    rollover() {
        const today = startOfToday();
        if (today.getTime() === this.dayStart.getTime()) return;
        this.dayStart = today;
        for (const [id, row] of this.rows) {
            if (!this.inScope(row)) this.rows.delete(id);
        }
        emit('day');
        emit('Ticket:status');
    }

    /**
     * Merge a saved instance into the mirror. `created`: it was just inserted. `fields`: the
     * columns the UPDATE wrote; only those are merged, because the other values of the instance
     * may be stale (two requests changing the same ticket at once, e.g. a recall while the agent
     * closes it: the recall must not put back the old status in the mirror).
     */
    async apply(instance, created = false, fields = null) {
        let partial = toRow(this.model, instance);
        const id = partial.id;
        if (id === undefined || id === null) return;
        const before = this.rows.get(id) || null;
        if (before && !created && fields) {
            const written = {};
            for (const key of fields) if (key in partial) written[key] = partial[key];
            partial = written;
        }
        let row = before ? { ...before, ...partial } : partial;
        if (created) {
            // Columns the INSERT did not set hold their default (NULL when none): no read needed
            for (const [key, attr] of Object.entries(this.model.rawAttributes)) {
                if (!(key in row)) row[key] = attr.defaultValue !== undefined && typeof attr.defaultValue !== 'object' ? attr.defaultValue : null;
            }
        }
        // Instance loaded with only some columns and not mirrored yet: read the full row once
        if (!before && Object.keys(this.model.rawAttributes).some(k => !(k in row))) {
            const full = await this.model.findByPk(id);
            if (!full) return;
            row = toRow(this.model, full);
        }
        if (this.inScope(row)) this.rows.set(id, row);
        else this.rows.delete(id);

        if (!before || before.statusID !== row.statusID || before.agentID !== row.agentID || before.serviceID !== row.serviceID) {
            emit('Ticket:status', { before, after: row });
        }
        emit('Ticket:change', { before, after: row });
    }

    remove(id) {
        const before = this.rows.get(id) || null;
        this.rows.delete(id);
        emit('Ticket:status', { before, after: null });
        emit('Ticket:change', { before, after: null });
    }

    attachHooks() {
        const ready = () => this.loaded;
        const onCreated = (instance, options) => {
            if (!ready()) return undefined;
            return afterWrite(options, () => this.apply(instance, true));
        };
        const onSaved = (instance, options) => {
            if (!ready()) return undefined;
            // Columns written by this save (Sequelize sets options.fields; read now, before a commit delay)
            const fields = options && Array.isArray(options.fields) ? [...options.fields] : null;
            return afterWrite(options, () => this.apply(instance, false, fields));
        };
        const onDestroyed = (instance, options) => {
            if (!ready()) return undefined;
            return afterWrite(options, async () => this.remove(instance.id));
        };
        const onBulk = (...args) => {
            if (!ready()) return undefined;
            return afterWrite(hookOptions(args), () => this.refresh());
        };
        this.model.addHook('afterCreate', 'memoryStore:Ticket', onCreated);
        this.model.addHook('afterUpdate', 'memoryStore:Ticket', onSaved);
        this.model.addHook('afterRestore', 'memoryStore:Ticket', onSaved);
        this.model.addHook('afterDestroy', 'memoryStore:Ticket', onDestroyed);
        ['afterUpsert', 'afterBulkCreate', 'afterBulkUpdate', 'afterBulkDestroy', 'afterBulkRestore']
            .forEach(hook => this.model.addHook(hook, 'memoryStore:Ticket', onBulk));
    }

    /** Local midnight that starts the mirrored range. */
    coverageStart() {
        this.rollover();
        return new Date(this.dayStart);
    }

    /** True when every ticket created at or after `date` is in memory. */
    covers(date) {
        return !!date && new Date(date).getTime() >= this.coverageStart().getTime();
    }

    get(id) {
        this.rollover();
        if (id === undefined || id === null) return null;
        const row = this.rows.get(Number(id));
        return row ? copy(row) : null;
    }

    /** Matching rows (copies), sorted by createdAt then id; pass desc=true for newest first. */
    filter(predicate = () => true, { desc = false } = {}) {
        this.rollover();
        const out = [];
        for (const row of this.rows.values()) if (predicate(row)) out.push(row);
        out.sort((a, b) => (new Date(a.createdAt) - new Date(b.createdAt)) || (a.id - b.id));
        if (desc) out.reverse();
        return copy(out);
    }

    count(predicate = () => true) {
        this.rollover();
        let n = 0;
        for (const row of this.rows.values()) if (predicate(row)) n++;
        return n;
    }

    /** Highest ticket number among tickets created at or after `since` (0 when none). */
    /** Highest ticket number created since `since`; with `prefix` (null = none), only that prefix's tickets. */
    maxNumberSince(since, { prefix } = {}) {
        this.rollover();
        const from = new Date(since).getTime();
        const byPrefix = prefix !== undefined;
        let max = 0;
        for (const row of this.rows.values()) {
            if (byPrefix && (row.prefix || null) !== (prefix || null)) continue;
            if (new Date(row.createdAt).getTime() >= from && Number(row.number) > max) max = Number(row.number);
        }
        return max;
    }

    /** Tests only: replace the content without a database. */
    seed(values = []) {
        this.dayStart = startOfToday();
        this.rows = new Map(values.map(v => {
            const row = toRow(this.model, buildForSeed(this.model, v));
            return [row.id, row];
        }));
        this.loaded = true;
        emit('Ticket:reload');
        emit('Ticket:status');
    }

    /**
     * A Sequelize instance for writing, built from memory (no SELECT). save() only writes the
     * changed columns. Falls back to the database for tickets outside the working set.
     */
    async instance(id) {
        const row = this.get(id);
        if (row) return this.model.build(row, { isNewRecord: false, raw: true });
        return this.model.findByPk(id);
    }
}

/* ------------------------------------------------------------------------------------------ */
/* Store                                                                                       */
/* ------------------------------------------------------------------------------------------ */

const byName = (field) => (a, b) => String(a[field] ?? '').localeCompare(String(b[field] ?? ''), undefined, { numeric: true, sensitivity: 'base' });

const tables = {
    services: new TableMirror('Services', db.Services),
    slas: new TableMirror('SLA', db.SLA),
    agents: new TableMirror('Agent', db.Agent),
    counters: new TableMirror('Counter', db.Counter, { sort: byName('name') }),
    preferences: new TableMirror('SitePreference', db.SitePreference),
    statusCodes: new TableMirror('StatusCode', db.StatusCode),
    wrapUpCodes: new TableMirror('WrapUpCode', db.WrapUpCode),
    roles: new TableMirror('Role', db.Role),
    displayConfigs: new TableMirror('DisplayConfig', db.DisplayConfig),
    breakingNews: new TableMirror('BreakingNews', db.BreakingNews),
    emergencyInfo: new TableMirror('EmergencyInfo', db.EmergencyInfo),
    tokens: new TableMirror('Token', db.Token, { sort: (a, b) => a.number - b.number }),
};
const tickets = new TicketMirror(db.Ticket);

/* Derived values (aggregates over history), dropped when one of their events fires. */
const memoEntries = new Map(); // key -> { promise, events }
function memo(key, events, compute) {
    const hit = memoEntries.get(key);
    if (hit) return hit.promise;
    const promise = Promise.resolve().then(compute);
    memoEntries.set(key, { promise, events });
    promise.catch(() => memoEntries.delete(key)); // never cache failures
    return promise;
}
function invalidate(event) {
    for (const [key, entry] of memoEntries) {
        if (entry.events.includes(event)) memoEntries.delete(key);
    }
}
['Ticket:status', 'day', ...Object.values(tables).map(t => t.name)].forEach(event => on(event, () => invalidate(event)));

let readyResolve;
let initialized = false;
const ready = new Promise(resolve => { readyResolve = resolve; });

async function loadAll() {
    await Promise.all([...Object.values(tables).map(t => t.refresh()), tickets.refresh()]);
    memoEntries.clear();
}

/** Load everything (retries until the database answers). Resolves `ready`. */
async function init({ retryMs = 5000 } = {}) {
    for (;;) {
        try {
            const started = Date.now();
            await loadAll();
            initialized = true;
            readyResolve();
            console.log(`[MemoryStore] loaded in ${Date.now() - started} ms:`, stats().counts);
            startResync();
            return;
        } catch (err) {
            console.error(`[MemoryStore] initial load failed, retrying in ${retryMs / 1000}s:`, err.message);
            await new Promise(r => setTimeout(r, retryMs));
        }
    }
}

let resyncTimer = null;
function startResync() {
    const minutes = parseFloat(process.env.MEMORY_RESYNC_MINUTES || '0');
    if (!(minutes > 0) || resyncTimer) return;
    resyncTimer = setInterval(() => {
        loadAll().catch(err => console.error('[MemoryStore] periodic resync failed:', err.message));
    }, minutes * 60000);
    resyncTimer.unref();
    console.log(`[MemoryStore] full resync every ${minutes} min`);
}

/** Resolves true once loaded, false if not loaded within `ms`. */
function waitReady(ms = 15000) {
    if (initialized) return Promise.resolve(true);
    return Promise.race([ready.then(() => true), new Promise(r => setTimeout(() => r(false), ms))]);
}

function stats() {
    const counts = {};
    Object.entries(tables).forEach(([k, t]) => { counts[k] = t.rows.size; });
    counts.tickets = tickets.rows.size;
    return {
        ready: initialized,
        ticketCoverageStart: tickets.dayStart.toISOString(),
        counts,
        derived: [...memoEntries.keys()],
        resyncMinutes: parseFloat(process.env.MEMORY_RESYNC_MINUTES || '0') || 0,
    };
}

/* ------------------------------------------------------------------------------------------ */
/* Convenience readers                                                                         */
/* ------------------------------------------------------------------------------------------ */

/** All preferences as { key: value }. */
function preferenceMap() {
    const obj = {};
    tables.preferences.list.forEach(p => { obj[p.key] = p.value; });
    return obj;
}

function preference(key, fallback = null) {
    const row = tables.preferences.rows.get(key);
    return row ? row.value : fallback;
}

/** Agent row without the password hash. */
function safeAgent(agent) {
    if (!agent) return agent;
    const { password, ...safe } = agent;
    return safe;
}

/** SLA of a service, or null when the service has none ("None" in the admin means no SLA). */
function slaForService(serviceID) {
    const service = tables.services.rows.get(Number(serviceID));
    const sla = service && service.slaID != null ? tables.slas.rows.get(Number(service.slaID)) : null;
    return sla ? copy(sla) : null;
}

/**
 * Adds a mirrored table for an optional module (helpers/modules.js), e.g. a Pro model. Call it
 * before init(); later calls load the table at once. Returns the existing mirror if already added.
 */
function addTable(key, name, model, opts) {
    if (tables[key]) return tables[key];
    const table = new TableMirror(name, model, opts);
    tables[key] = table;
    module.exports[key] = table;
    on(name, () => invalidate(name));
    if (initialized) table.refresh().catch(err => console.error(`[MemoryStore] loading ${name} failed:`, err.message));
    return table;
}

module.exports = {
    ...tables,
    addTable,
    tickets,
    TICKET_STATUS_CLOSED,
    init,
    ready,
    waitReady,
    isReady: () => initialized,
    reload: loadAll,
    stats,
    memo,
    on,
    preferenceMap,
    preference,
    safeAgent,
    slaForService,
    startOfToday,
};
