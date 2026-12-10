/**
 * Ticket numbering. Four choices, set by the admin (page Tokens, "Numbering"):
 *
 *   token      pre-printed tokens, nothing printed (site preference queueMode = 'token',
 *              see helpers/tokens.js): the ticket takes the token number, no prefix
 *   plain      printed tickets 1, 2, 3… for all services, no prefix
 *   global     printed tickets, one sequence for all services, with the service prefix:
 *              A1, B2, A3…
 *   perPrefix  printed tickets, one sequence per prefix: A1, B1, A2… (services without a
 *              prefix share their own sequence: 1, 2, 3…)
 *
 * queueMode stays 'ticket' | 'token'; the printed modes are the site preference
 * ticketNumbering = 'plain' | 'global' | 'perPrefix'. Numbers restart at local midnight.
 *
 * Editions: the Community edition numbers printed tickets 1, 2, 3 ('plain'). Tokens and the
 * prefix numberings need the Pro "numbering" module (helpers/modules.js); without it the saved
 * choice is kept but 'plain' printed tickets are used.
 *
 * Prefix: Services.prefix, 1 to 3 letters A–Z (stored upper case), null = none. A service
 * without a prefix uses its parent's (nearest ancestor with one). The ticket keeps the prefix
 * and the shown number (`label`, e.g. "A12") it was created with, so renaming a prefix never
 * changes tickets already handed out.
 */
const store = require('./memoryStore');
const tokens = require('./tokens');
const modules = require('./modules');

const NUMBERINGS = ['plain', 'global', 'perPrefix'];
const CHOICES = ['token', ...NUMBERINGS];
const PREFIX_MAX = 3;

/** Printed-ticket numbering in use ('plain' when unset or unknown). */
function ticketNumbering() {
    if (!modules.has('numbering')) return 'plain';
    const value = String(store.preference('ticketNumbering', 'plain') || '').trim();
    return NUMBERINGS.includes(value) ? value : 'plain';
}

/** Choices this server allows: every one with the Pro numbering module, else only 'plain'. */
const allowedChoices = () => (modules.has('numbering') ? CHOICES : ['plain']);

/** The admin's choice: 'token' | 'plain' | 'global' | 'perPrefix'. */
function numberingChoice() {
    return tokens.queueMode() === 'token' ? 'token' : ticketNumbering();
}

/**
 * Prefix typed by the admin -> null (none), 'ABC', or undefined when invalid.
 * Accepts lower case and spaces around it ("  a " -> "A").
 */
function cleanPrefix(value) {
    if (value === undefined || value === null) return null;
    const s = String(value).trim().toUpperCase();
    if (!s) return null;
    return /^[A-Z]{1,3}$/.test(s) ? s : undefined;
}

const PREFIX_ERROR = `The prefix must be 1 to ${PREFIX_MAX} letters (A–Z), or empty for none`;

/** Prefix of a service: its own, else the nearest ancestor's; null when none. */
function servicePrefix(serviceID) {
    const seen = new Set();
    for (let s = store.services.get(serviceID); s && !seen.has(Number(s.serviceCode)); s = s.parent ? store.services.get(s.parent) : null) {
        seen.add(Number(s.serviceCode));
        const p = cleanPrefix(s.prefix);
        if (p) return p;
    }
    return null;
}

/** Shown number: prefix + number ("A12"), or just the number. */
const labelOf = (prefix, number) => `${prefix || ''}${number}`;

/**
 * Number, prefix and label of a new printed ticket for this service (ticket mode only).
 * Must run inside the one-at-a-time creation chain (routes/tickets.js).
 */
/**
 * Numbers count from midnight, or from a "Reset today's queue" made today
 * (preference numbering_reset_at, helpers/dataTools/reset.js).
 */
function numberingStart() {
    const today = store.startOfToday();
    const resetAt = new Date(store.preference('numbering_reset_at', '') || 0);
    return !Number.isNaN(resetAt.getTime()) && resetAt > today ? resetAt : today;
}

function nextTicketNumber(serviceID) {
    const numbering = ticketNumbering();
    const since = numberingStart();
    if (numbering === 'plain') {
        const number = store.tickets.maxNumberSince(since) + 1;
        return { number, prefix: null, label: labelOf(null, number) };
    }
    const prefix = servicePrefix(serviceID);
    const number = numbering === 'perPrefix'
        ? store.tickets.maxNumberSince(since, { prefix }) + 1
        : store.tickets.maxNumberSince(since) + 1;
    return { number, prefix, label: labelOf(prefix, number) };
}

module.exports = {
    NUMBERINGS,
    CHOICES,
    PREFIX_ERROR,
    ticketNumbering,
    numberingChoice,
    allowedChoices,
    cleanPrefix,
    servicePrefix,
    labelOf,
    numberingStart,
    nextTicketNumber,
};
