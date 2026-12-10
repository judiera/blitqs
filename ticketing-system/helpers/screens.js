/**
 * Display screen lists.
 *
 * A counter shows its calls on one or more screens; the list is stored as text, "1,3"
 * (Counter.screenID, and Ticket.screenId for the screens a call is shown on).
 * null (or empty, or the legacy 0) means all screens.
 */
const store = require('./memoryStore');

/** Normalised list "1,3" from an array, a number or text ("1, 3"); null = all screens. undefined stays undefined. */
function screenList(value) {
    if (value === undefined) return undefined;
    if (value === null) return null;
    const parts = Array.isArray(value) ? value : String(value).split(/[\s,;]+/);
    const ids = [...new Set(parts
        .map(v => String(v).trim())
        .filter(v => /^\d{1,4}$/.test(v))
        .map(v => String(Number(v)))
        .filter(v => v !== '0'))]
        .sort((a, b) => Number(a) - Number(b));
    return ids.length ? ids.join(',') : null;
}

/** The screens of a list, as an array of strings ([] = all screens). */
const screensOf = (value) => (screenList(value) || '').split(',').filter(Boolean);

/**
 * Is a call sent to `list` shown on `screen`? A display numbered 0 (like a display without a
 * number) shows every call: 0 means "all screens" everywhere else too.
 */
function screensInclude(list, screen) {
    const own = screensOf(screen);
    if (own.length === 0) return true;
    const ids = screensOf(list);
    return ids.length === 0 || own.some(s => ids.includes(s));
}

/** Screens an agent's calls go to: those of their counter (null = all screens). */
function screensForAgent(agent) {
    if (!agent) return null;
    const counter = agent.counterID ? store.counters.get(agent.counterID) : null;
    if (counter) return screenList(counter.screenID);
    return screenList(agent.screenID); // agent without counter: legacy single screen
}

/** First screen of a list as a number (Agent.screenID is a single integer), 0 when all. */
const firstScreen = (value) => Number(screensOf(value)[0] || 0);

module.exports = { screenList, screensOf, screensInclude, screensForAgent, firstScreen };
