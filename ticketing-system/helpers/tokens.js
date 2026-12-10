/**
 * Token mode: pre-printed tokens replace printed tickets.
 *
 * Site preference `queueMode`: 'ticket' (default, the kiosk prints and numbers go up) or
 * 'token' (nothing is printed: the reception agent types the number of the token handed out,
 * and the ticket takes that number). The mode is meant to be set at the start of the day.
 *
 * A token is "in use" while one of today's tickets holding it is still open (NEW, ASSIGNED,
 * HOLD, TRANSFERRED). It is free again as soon as that ticket is closed or cancelled. Only
 * today's tickets count, so a ticket forgotten yesterday never blocks a token.
 *
 * Queue order stays arrival order (createdAt): token numbers need not go up.
 */
const store = require('./memoryStore');

const modules = require('./modules');
const QUEUE_MODES = ['ticket', 'token'];
const OPEN_STATUSES = [0, 1, 2, 3]; // NEW, ASSIGNED, HOLD, TRANSFERRED
const MAX_TOKEN_NUMBER = 999999;

/** 'ticket' | 'token'. Tokens need the Pro "numbering" module: printed tickets without it. */
function queueMode() {
    const mode = String(store.preference('queueMode', 'ticket') || '').trim().toLowerCase();
    if (mode === 'token' && !modules.has('numbering')) return 'ticket';
    return QUEUE_MODES.includes(mode) ? mode : 'ticket';
}

/** Error with a machine-readable `code` and the HTTP status to answer with. */
function tokenError(code, message, status = 400, extra = {}) {
    const error = new Error(message);
    error.name = 'TokenError';
    error.code = code;
    error.status = status;
    Object.assign(error, extra);
    return error;
}

/** Positive whole number up to MAX_TOKEN_NUMBER, or null. Accepts "057". */
function parseTokenNumber(value) {
    const s = String(value ?? '').trim();
    if (!/^\d+$/.test(s)) return null;
    const n = Number(s);
    return n >= 1 && n <= MAX_TOKEN_NUMBER ? n : null;
}

/** { tokenID: open ticket of today } */
function openTicketsByToken() {
    const since = store.startOfToday().getTime();
    const map = new Map();
    store.tickets.filter(t => t.tokenID != null
        && OPEN_STATUSES.includes(Number(t.statusID))
        && new Date(t.createdAt).getTime() >= since)
        .forEach(t => { if (!map.has(Number(t.tokenID))) map.set(Number(t.tokenID), t); });
    return map;
}

const ticketSummary = (t) => t && ({ id: t.id, number: t.number, serviceID: t.serviceID, statusID: t.statusID, createdAt: t.createdAt });

/** Token row + state: 'inactive' | 'inUse' | 'free', and the open ticket when in use. */
function withState(token, inUse = openTicketsByToken()) {
    const ticket = inUse.get(Number(token.id)) || null;
    const state = !token.isActive ? 'inactive' : ticket ? 'inUse' : 'free';
    return { ...token, state, ticket: ticketSummary(ticket) };
}

/**
 * The token for a new ticket, or throws a TokenError:
 * TOKEN_REQUIRED, TOKEN_UNKNOWN, TOKEN_INACTIVE, TOKEN_IN_USE (409).
 */
function tokenForNewTicket(value) {
    if (value === undefined || value === null || String(value).trim() === '') {
        throw tokenError('TOKEN_REQUIRED', 'Token mode: the token number is required');
    }
    const number = parseTokenNumber(value);
    const token = number !== null ? store.tokens.find(t => Number(t.number) === number) : null;
    if (!token) {
        throw tokenError('TOKEN_UNKNOWN', `Token ${String(value).trim()} does not exist`);
    }
    if (!token.isActive) {
        throw tokenError('TOKEN_INACTIVE', `Token ${token.number} is disabled`);
    }
    const ticket = openTicketsByToken().get(Number(token.id));
    if (ticket) {
        throw tokenError('TOKEN_IN_USE', `Token ${token.number} is already in use`, 409, { ticket: ticketSummary(ticket) });
    }
    return token;
}

module.exports = {
    QUEUE_MODES,
    MAX_TOKEN_NUMBER,
    queueMode,
    tokenError,
    parseTokenNumber,
    openTicketsByToken,
    withState,
    tokenForNewTicket,
};
