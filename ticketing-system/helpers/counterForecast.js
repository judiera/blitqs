/**
 * Counter forecast: which waiting tickets each counter will most likely call next, and when.
 *
 * It replays the real distribution rule of assignNextTicketToAgent (routes/tickets.js):
 *  - only agents with a counter can take tickets;
 *  - an agent takes the OLDEST NEW ticket among its priority services, otherwise among its
 *    regular services (both lists merged when treatPriorityAsRegular === 'yes');
 *  - a ticket goes to exactly one counter.
 *
 * Simulation: every counter gets an estimated "free at" time (now when idle, call time +
 * expected duration when serving). The counter that becomes free first takes its next
 * ticket, which is then reserved; its free time moves forward by that service's expected
 * duration. Repeat until every counter has `depth` tickets or nothing it can take remains.
 *
 * Expected durations come from tickets closed in the last 7 days (call → close), per service
 * when there are enough samples, else overall, else DEFAULT_DURATION_S.
 */
const { Op } = require('sequelize');
const db = require('../models');
const store = require('./memoryStore');
const { urgentFirst } = require('./transfer');

const STATUS = { NEW: 0, ASSIGNED: 1, CLOSED: 4 };
const DEFAULT_DURATION_S = 300;
const MIN_DURATION_S = 30;
const MAX_DURATION_S = 3600;
const MIN_SAMPLES = 3;
const HISTORY_DAYS = 7;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const median = (values) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Expected handling time in seconds: { byService: {id: s}, overall: s }.
 * Reads 7 days of history, so it is memoized and only recomputed after a ticket changes
 * status (or at midnight), not on every forecast request.
 */
const loadDurations = () => store.memo('forecast:durations', ['Ticket:status', 'day'], computeDurations);

async function computeDurations() {
  const since = new Date(Date.now() - HISTORY_DAYS * 24 * 3600 * 1000);
  const closed = await db.Ticket.findAll({
    where: { statusID: STATUS.CLOSED, showTime: { [Op.ne]: null }, updatedAt: { [Op.gte]: since } },
    attributes: ['serviceID', 'showTime', 'updatedAt'],
    raw: true,
  });
  const all = [];
  const perService = {};
  closed.forEach(t => {
    const s = (new Date(t.updatedAt) - new Date(t.showTime)) / 1000;
    if (!(s > 0) || s > 4 * 3600) return; // ignore broken / forgotten tickets
    all.push(s);
    (perService[t.serviceID] = perService[t.serviceID] || []).push(s);
  });
  const overallRaw = all.length >= MIN_SAMPLES ? median(all) : DEFAULT_DURATION_S;
  const overall = clamp(overallRaw, MIN_DURATION_S, MAX_DURATION_S);
  const byService = {};
  Object.entries(perService).forEach(([id, list]) => {
    if (list.length >= MIN_SAMPLES) byService[id] = clamp(median(list), MIN_DURATION_S, MAX_DURATION_S);
  });
  return { byService, overall };
}

const hasCounter = (agent) =>
  (agent.counterID !== null && agent.counterID !== undefined) ||
  (agent.agentCounter && agent.agentCounter.toLowerCase() !== 'none');

const ticketInfo = (t) => (t ? { id: t.id, number: t.number, label: t.label || String(t.number), serviceID: t.serviceID, statusID: t.statusID, isPriority: !!t.isPriority } : null);

/**
 * @param {object} [opts]
 * @param {number} [opts.depth=3] tickets to predict per counter
 * @returns {Promise<{generatedAt: string, averageServiceSeconds: number, waitingCount: number, counters: object[]}>}
 */
async function buildCounterForecast({ depth = 3 } = {}) {
  const now = Date.now();
  depth = clamp(parseInt(depth, 10) || 3, 1, 10);

  // Agents, counters and open tickets come from memory
  const agents = store.agents.all().map(a => {
    const counter = a.counterID != null ? store.counters.get(a.counterID) : null;
    return { ...a, counter: counter ? { id: counter.id, name: counter.name } : null };
  });
  const assigned = store.tickets.filter(t => t.statusID === STATUS.ASSIGNED);
  // Same order as the agents' "Next": urgent transfers first, then by arrival
  const waiting = urgentFirst(store.tickets.filter(t => t.statusID === STATUS.NEW));
  const durations = await loadDurations();
  const durationOf = (serviceID) => durations.byService[serviceID] ?? durations.overall;

  const currentByAgent = {};
  assigned.forEach(t => { if (t.agentID != null && !currentByAgent[t.agentID]) currentByAgent[t.agentID] = t; });

  // One simulation slot per agent able to take tickets
  const slots = agents.map(agent => {
    let priority = agent.priorityServiceCodeList || [];
    let regular = agent.serviceCodeList || [];
    if (agent.treatPriorityAsRegular === 'yes') {
      regular = [...new Set([...priority, ...regular])];
      priority = [];
    }
    const current = currentByAgent[agent.agentID] || null;
    let freeAt = now;
    if (current) {
      const started = current.showTime ? new Date(current.showTime).getTime() : now;
      // Still serving: at least a short while more, even when the average is already exceeded
      freeAt = Math.max(started + durationOf(current.serviceID) * 1000, now + MIN_DURATION_S * 1000);
    }
    return {
      agent,
      canServe: hasCounter(agent),
      lists: [new Set(priority.map(Number)), new Set(regular.map(Number))],
      current,
      freeAt,
      upcoming: [],
    };
  });

  // Replay the distribution
  const pool = [...waiting];
  const active = slots.filter(s => s.canServe && (s.lists[0].size || s.lists[1].size));
  while (pool.length && active.length) {
    active.sort((a, b) => a.freeAt - b.freeAt || a.agent.agentID - b.agent.agentID);
    const slot = active[0];
    let index = -1;
    for (const list of slot.lists) {
      index = pool.findIndex(t => list.has(Number(t.serviceID)));
      if (index >= 0) break;
    }
    if (index < 0) { active.shift(); continue; } // nothing left this counter can take
    const [ticket] = pool.splice(index, 1);
    slot.upcoming.push({
      ...ticketInfo(ticket),
      etaAt: new Date(slot.freeAt).toISOString(),
      etaMinutes: Math.max(0, Math.round((slot.freeAt - now) / 60000)),
    });
    slot.freeAt += durationOf(ticket.serviceID) * 1000;
    if (slot.upcoming.length >= depth) active.shift();
  }

  const counters = slots.map(({ agent, canServe, current, upcoming }) => ({
    agentID: agent.agentID,
    agentName: agent.agentName,
    counterName: agent.counter ? agent.counter.name : (agent.agentCounter || null),
    counterID: agent.counterID,
    screenID: agent.screenID,
    hasCounter: canServe,
    currentTicket: ticketInfo(current),
    nextTicket: upcoming[0] || null, // kept for older clients
    upcoming,
    treatPriorityAsRegular: agent.treatPriorityAsRegular,
  }));

  return {
    generatedAt: new Date(now).toISOString(),
    averageServiceSeconds: Math.round(durations.overall),
    waitingCount: waiting.length,
    counters,
  };
}

module.exports = { buildCounterForecast };
