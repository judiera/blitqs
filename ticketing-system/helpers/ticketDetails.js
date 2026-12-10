/**
 * Everything known about one ticket, for the admin ticket page (GET /tickets/:id/details).
 * Names (services, agents, wrap-up codes) come from the in-memory store; the ticket's
 * history, wrap-up codes, comments and data rows are read by the route and passed in.
 */
const store = require('./memoryStore');
const { calculateTicketSLASync, getSLAStatusColor, getSLAStatusText } = require('./slaHelper');

const STATUS = { NEW: 0, ASSIGNED: 1, HOLD: 2, TRANSFERRED: 3, CLOSED: 4, CANCELLED: 5 };
const FINISHED = [STATUS.CLOSED, STATUS.CANCELLED];

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const time = (v) => (v ? new Date(v).getTime() : null);
// Empty wrap-up levels are stored as 'NA'
const level = (v) => (v && v !== 'NA' ? v : null);
const iso = (ms) => (ms === null || ms === undefined ? null : new Date(ms).toISOString());

function agentRef(agentID) {
    const id = num(agentID);
    if (id === null) return null;
    const agent = store.agents.get(id);
    return { agentID: id, agentName: agent ? agent.agentName : `Agent #${id} (deleted)` };
}

function serviceRef(serviceID) {
    const id = num(serviceID);
    if (id === null) return null;
    const service = store.services.get(id);
    if (!service) return { id, name: `Service #${id} (deleted)`, path: [] };
    // serviceCode is the primary key (= serviceID)
    const nameOf = (s) => s.title_en || s.title_fr || s.title_mg || s.description || `Service #${s.serviceCode}`;
    // Parent folders, top first (guard against loops)
    const path = [];
    const seen = new Set([id]);
    let parent = service.parent != null ? store.services.get(service.parent) : null;
    while (parent && !seen.has(Number(parent.serviceCode))) {
        seen.add(Number(parent.serviceCode));
        path.unshift(nameOf(parent));
        parent = parent.parent != null ? store.services.get(parent.parent) : null;
    }
    return {
        id,
        name: nameOf(service),
        title_en: service.title_en,
        title_fr: service.title_fr,
        title_mg: service.title_mg,
        path
    };
}

/** History rows -> readable events, with transfers and service changes recognised. */
function describeHistory(historyRows) {
    let currentAgent = null;
    return historyRows.map(row => {
        const message = String(row.message || '');
        const agentID = num(row.agentID);
        let type = 'other';
        let label = message;
        let fromAgent = null;
        let fromService = null;
        let toService = null;

        if (message === 'CREATE') {
            type = 'created'; label = 'Ticket created';
        } else if (message === 'ASSIGN') {
            if (currentAgent !== null && agentID !== null && agentID !== currentAgent) {
                type = 'transferred'; label = 'Transferred'; fromAgent = agentRef(currentAgent);
            } else {
                type = 'assigned'; label = 'Taken by agent';
            }
        } else if (message === 'STATUS UPDATE') {
            type = 'status'; label = 'Status changed';
        } else if (message === 'REQUEUE') {
            type = 'requeued'; label = 'Sent back to the queue';
        } else if (message === 'URGENT') {
            type = 'urgent'; label = 'Urgent: head of the queue';
        } else if (message === 'RETURN REQUESTED') {
            type = 'return-requested'; label = 'To be sent back to this agent afterwards';
        } else if (message === 'RETURNED') {
            type = 'returned'; label = 'Sent back to the agent';
        } else if (message === 'SCREEN CALL') {
            type = 'called'; label = 'Called on screen';
        } else if (message === 'SHOWED') {
            type = 'shown'; label = 'Shown on screen';
        } else if (message.startsWith('SERVICE CHANGED')) {
            type = 'service'; label = 'Service changed';
            const m = /:\s*(\d+)\s*->\s*(\d+)/.exec(message);
            if (m) { fromService = serviceRef(m[1]); toService = serviceRef(m[2]); }
        }

        if (message === 'ASSIGN' && agentID !== null) currentAgent = agentID;
        if (message === 'REQUEUE') currentAgent = null;

        return {
            id: row.id,
            at: iso(time(row.createdAt)),
            type,
            label,
            message,
            statusID: num(row.statusID),
            agent: agentRef(agentID),
            fromAgent,
            service: serviceRef(row.newServiceID),
            fromService,
            toService
        };
    });
}

/**
 * Time spent in each status, from the status carried by every history row. The first period
 * starts at the ticket creation (status NEW) even if the CREATE row is missing.
 */
function statusDurations(ticket, historyRows, nowMs) {
    const seconds = { 0: 0, 1: 0, 2: 0, 3: 0 };
    const changes = [{ at: time(ticket.createdAt), statusID: STATUS.NEW }];
    for (const row of historyRows) {
        const at = time(row.createdAt);
        const statusID = num(row.statusID);
        if (at === null || statusID === null) continue;
        if (statusID !== changes[changes.length - 1].statusID) changes.push({ at, statusID });
    }
    const last = changes[changes.length - 1];
    let end = nowMs;
    if (FINISHED.includes(last.statusID)) end = last.at;
    else if (FINISHED.includes(num(ticket.statusID))) end = time(ticket.updatedAt) ?? nowMs;

    let finishedAt = FINISHED.includes(last.statusID) ? last.at : null;
    if (finishedAt === null && FINISHED.includes(num(ticket.statusID))) finishedAt = time(ticket.updatedAt);

    for (let i = 0; i < changes.length; i++) {
        const { at, statusID } = changes[i];
        if (FINISHED.includes(statusID)) break;
        const until = i + 1 < changes.length ? changes[i + 1].at : end;
        if (statusID in seconds) seconds[statusID] += Math.max(0, Math.round((until - at) / 1000));
    }
    return { seconds, finishedAt };
}

/** Agents who had the ticket, in order, with the time they got it. */
function handlers(events) {
    const list = [];
    for (const e of events) {
        if ((e.type === 'assigned' || e.type === 'transferred') && e.agent) {
            const previous = list[list.length - 1];
            if (!previous || previous.agent.agentID !== e.agent.agentID) list.push({ agent: e.agent, since: e.at, via: e.type });
        }
    }
    return list;
}

function buildTicketDetails(ticket, { history = [], wrapUps = [], comments = [], data = [] } = {}, now = new Date()) {
    const nowMs = now.getTime();
    const events = describeHistory(history);
    const { seconds, finishedAt } = statusDurations(ticket, history, nowMs);
    const firstTaken = events.find(e => e.type === 'assigned' || e.type === 'transferred');
    const firstCalled = events.find(e => e.type === 'called');
    const lastShown = [...events].reverse().find(e => e.type === 'shown');

    const sla = calculateTicketSLASync(ticket);
    const statusID = num(ticket.statusID);

    return {
        ticket: { ...ticket },
        status: { id: statusID, description: store.statusCodes.get(statusID)?.description || null },
        service: serviceRef(ticket.serviceID),
        agent: agentRef(ticket.agentID),
        counterName: ticket.counterName || null,
        screens: ticket.screenId || null,
        sla: { ...sla, color: getSLAStatusColor(sla), statusText: getSLAStatusText(sla) },
        times: {
            createdAt: iso(time(ticket.createdAt)),
            firstTakenAt: firstTaken ? firstTaken.at : iso(time(ticket.assignedAt)),
            firstCalledAt: firstCalled ? firstCalled.at : null,
            lastShownAt: lastShown ? lastShown.at : iso(time(ticket.showTime)),
            closedAt: statusID === STATUS.CLOSED ? iso(finishedAt) : null,
            cancelledAt: statusID === STATUS.CANCELLED ? iso(finishedAt) : null,
            waitingSeconds: seconds[STATUS.NEW],
            servingSeconds: seconds[STATUS.ASSIGNED],
            holdSeconds: seconds[STATUS.HOLD],
            transferPendingSeconds: seconds[STATUS.TRANSFERRED],
            totalSeconds: Math.max(0, Math.round(((finishedAt ?? nowMs) - time(ticket.createdAt)) / 1000))
        },
        handlers: handlers(events),
        transfers: events.filter(e => e.type === 'transferred').map(e => ({ at: e.at, from: e.fromAgent, to: e.agent })),
        serviceChanges: events.filter(e => e.type === 'service').map(e => ({ at: e.at, from: e.fromService, to: e.toService, by: e.agent })),
        history: events,
        wrapUpCodes: wrapUps.map(w => {
            const code = store.wrapUpCodes.get(w.wrapUpCodeID);
            return {
                id: num(w.wrapUpCodeID),
                at: iso(time(w.createdAt)),
                N1: code ? level(code.N1) : null,
                N2: code ? level(code.N2) : null,
                N3: code ? level(code.N3) : null,
                isActive: code ? code.isActive !== false : false,
                missing: !code
            };
        }),
        comments: comments.map(c => ({ id: c.id, at: iso(time(c.createdAt)), author: agentRef(c.agentID), text: c.text })),
        data: data.map(d => ({ id: d.id, at: iso(time(d.createdAt)), problem: d.problem, solution: d.solution, otherInformation: d.otherInformation }))
    };
}

module.exports = { buildTicketDetails, describeHistory, statusDurations };
