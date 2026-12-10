/**
 * Optional modules (BlitQS Pro: SMS notification, agent presence, reports...).
 *
 * The Community edition runs without any module. When the folder `pro/` (or BLITQS_PRO_DIR) is
 * present, it is loaded at startup; it checks its licence key and registers its modules here.
 * The core calls the extension points below and never needs to know which modules exist:
 *
 *   ticketCreated(ticket, { phone, language })  -> extra fields for the POST /tickets answer
 *   ticketDetails(id)                           -> extra fields for GET /tickets/:id/details
 *   agentAction(agent)                          the agent calls a customer (await-ed)
 *   agentView(agent)                            -> agent as the ticket routing sees it
 *   agentAvailable(agent)                       -> false when the agent is known to be away (not connected)
 *   start()                                     after the database and the memory store are ready
 *
 * GET /modules (public) tells the apps which edition runs and which modules are active, so they
 * show or hide their parts. A module is active only while `isActive(id)` says so: the Pro loader
 * answers from the licence, so a new key takes effect without a restart.
 */
const fs = require('fs');
const path = require('path');

const HOOKS = ['ticketCreated', 'ticketDetails', 'agentAction', 'agentView', 'agentAvailable', 'start'];
const registered = new Map(); // id -> { id, name, hooks, publicPreferences }
let edition = 'community';
let isActive = () => false;
let licenceInfo = () => null;

/**
 * Called by the Pro loader: the edition name, the check "is this module allowed now" (licence)
 * and what to show about the licence (no secrets).
 */
function setEdition(name, activeCheck, licenceSummary) {
    edition = name;
    isActive = activeCheck || (() => false);
    licenceInfo = licenceSummary || (() => null);
}

/** mod = { id, name, hooks: { ticketCreated, ... }, publicPreferences: ['sms_enabled'] } */
function register(mod) {
    if (!mod || !mod.id) throw new Error('A module needs an id');
    const unknown = Object.keys(mod.hooks || {}).filter(h => !HOOKS.includes(h));
    if (unknown.length) throw new Error(`Module ${mod.id}: unknown hook ${unknown.join(', ')}`);
    registered.set(mod.id, { id: mod.id, name: mod.name || mod.id, hooks: mod.hooks || {}, publicPreferences: mod.publicPreferences || [] });
}

const has = (id) => registered.has(id) && !!isActive(id);
const activeModules = () => [...registered.values()].filter(m => has(m.id));
const withHook = (hook) => activeModules().filter(m => typeof m.hooks[hook] === 'function');

async function collect(hook, ...args) {
    const out = {};
    for (const m of withHook(hook)) {
        try {
            Object.assign(out, (await m.hooks[hook](...args)) || {});
        } catch (err) {
            console.error(`[modules] ${m.id}.${hook} failed:`, err.message);
        }
    }
    return out;
}

const ticketCreated = (ticket, input) => collect('ticketCreated', ticket, input);
const ticketDetails = (id) => collect('ticketDetails', id);

async function agentAction(agent) {
    for (const m of withHook('agentAction')) {
        try { await m.hooks.agentAction(agent); } catch (err) { console.error(`[modules] ${m.id}.agentAction failed:`, err.message); }
    }
}

/** Synchronous (ticket routing): each module may return a changed copy of the agent. */
function agentView(agent) {
    if (!agent) return agent;
    return withHook('agentView').reduce((a, m) => {
        try { return m.hooks.agentView(a) || a; } catch (err) { console.error(`[modules] ${m.id}.agentView failed:`, err.message); return a; }
    }, agent);
}

/**
 * Can a ticket be sent to this agent? Community has no way to know: always true. A module
 * (Pro presence) may answer false when the agent is not connected.
 */
function agentAvailable(agent) {
    if (!agent) return false;
    return withHook('agentAvailable').every(m => {
        try { return m.hooks.agentAvailable(agent) !== false; } catch (err) { console.error(`[modules] ${m.id}.agentAvailable failed:`, err.message); return true; }
    });
}

function start() {
    for (const m of registered.values()) {
        if (typeof m.hooks.start !== 'function') continue;
        try { m.hooks.start(); } catch (err) { console.error(`[modules] ${m.id}.start failed:`, err.message); }
    }
}

const isPublicPreference = (key) => activeModules().some(m => m.publicPreferences.includes(key));

/** What GET /modules answers (no secrets: the apps read it before sign-in). */
function info() {
    return {
        edition,
        modules: activeModules().map(m => m.id),
        available: [...registered.keys()],
        licence: licenceInfo(),
    };
}

/**
 * Loads `pro/` if present. The Pro loader receives { app, modules } and must register its
 * routes on `app` (guarded by its licence) and its modules with register().
 */
function load(app) {
    const dir = process.env.BLITQS_PRO_DIR ? path.resolve(process.env.BLITQS_PRO_DIR) : path.join(__dirname, '..', 'pro');
    if (!fs.existsSync(path.join(dir, 'index.js'))) {
        console.log('[modules] BlitQS Community edition (no Pro modules)');
        return info();
    }
    try {
        require(dir).load({ app, modules: module.exports });
    } catch (err) {
        console.error('[modules] the Pro modules could not be loaded:', err);
        setEdition('community', null, () => ({ status: 'error', message: `The Pro modules could not be loaded: ${err.message}` }));
    }
    const now = info();
    console.log(`[modules] BlitQS ${now.edition} edition, modules: ${now.modules.join(', ') || 'none active'}${now.licence && now.licence.status !== 'valid' ? ` (licence: ${now.licence.status})` : ''}`);
    return now;
}

module.exports = {
    HOOKS, register, setEdition, has, info, load, start,
    ticketCreated, ticketDetails, agentAction, agentView, agentAvailable, isPublicPreference,
    _reset: () => { registered.clear(); setEdition('community'); },
};
