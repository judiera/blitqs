/*
 * Live activity in demo mode: customers take tickets and the demo agents call, serve and close them, through
 * the same code as the kiosks and the agent app, so screens, dashboards and the agent queue all move.
 * Times are shortened (a visit lasts 40 s to 3 min) so a demo shows several calls a minute.
 * The presenter's account ("demo", counter 10) is never used here: tickets stay in the queue for it.
 */
const db = require('../models');
const store = require('./memoryStore');
const { AGENTS } = require('./demoData');

const TICK_MS = 4000;
const MAX_WAITING = 18;           // no new customers while this many wait
const ARRIVAL_PER_TICK = 0.22;    // about one ticket every 18 s
const SERVICE_WEIGHTS = { 1: 30, 2: 8, 3: 7, 4: 10, 5: 20, 6: 9, 7: 8, 8: 8 };
const WRAP_UP = { 1: [1, 2], 2: [3, 4], 3: [5, 6], 4: [7, 8], 5: [9], 6: [10], 7: [11, 12], 8: [13] };

let timer = null;
const desks = new Map(); // agentID -> { busyUntil, ticketID, noShow }

function weightedService() {
    const entries = Object.entries(SERVICE_WEIGHTS).filter(([code]) => store.services.get(Number(code)));
    let r = Math.random() * entries.reduce((s, [, w]) => s + w, 0);
    for (const [code, w] of entries) { r -= w; if (r <= 0) return Number(code); }
    return entries.length ? Number(entries[0][0]) : null;
}

/** Demo agents the simulator plays: regular agents (relief agents only stand in on history days off). */
function simulatedAgents() {
    const names = new Set(AGENTS.filter(a => !a.presenter && !a.relief).map(a => a.name));
    return store.agents.all().filter(a => names.has(a.agentName));
}

async function tick(actions) {
    if (!store.isReady()) return;
    const { TICKET_STATUS: S } = actions;
    const waiting = store.tickets.filter(t => t.statusID === S.NEW).length;

    // A customer arrives
    if (waiting < MAX_WAITING && Math.random() < ARRIVAL_PER_TICK) {
        const serviceID = weightedService();
        if (serviceID) await actions.createTicket(serviceID).catch(err => console.error('[demo] create:', err.message));
    }

    const now = Date.now();
    for (const agent of simulatedAgents()) {
        const desk = desks.get(agent.agentID) || {};
        const current = store.tickets.filter(t => t.statusID === S.ASSIGNED && Number(t.agentID) === agent.agentID)[0];

        if (current) {
            if (desk.ticketID !== current.id) {
                // Ticket taken over (generated "being served", or called before a restart): finish it soon
                desks.set(agent.agentID, { ticketID: current.id, busyUntil: now + (40 + Math.random() * 120) * 1000, noShow: false });
                continue;
            }
            if (now < desk.busyUntil) continue;
            try {
                if (desk.noShow) {
                    await actions.updateTicketStatus(current.id, S.CANCELLED);
                } else {
                    await actions.updateTicketStatus(current.id, S.CLOSED);
                    const codes = WRAP_UP[current.serviceID] || [];
                    if (codes.length) {
                        await db.TicketWrapUpCode.create({ ticketID: current.id, wrapUpCodeID: codes[Math.floor(Math.random() * codes.length)] })
                            .catch(() => {});
                    }
                }
            } catch (err) {
                console.error('[demo] close:', err.message);
            }
            desks.set(agent.agentID, { busyUntil: now + (8 + Math.random() * 25) * 1000 }); // short pause
            continue;
        }

        if (desk.busyUntil && now < desk.busyUntil) continue; // pause between customers
        try {
            const ticket = await actions.queueNextTicket(agent.agentID, agent.treatPriorityAsRegular || 'no');
            const noShow = Math.random() < 0.05;
            desks.set(agent.agentID, {
                ticketID: ticket.id, noShow,
                busyUntil: Date.now() + (noShow ? 45 : 40 + Math.random() * 140) * 1000,
            });
            if (noShow) {
                // Customer not there: called again on screen before the ticket is cancelled
                setTimeout(() => actions.callOrRecallTicket(ticket.id).catch(() => {}), 20000);
            }
        } catch {
            desks.set(agent.agentID, { busyUntil: now + 6000 }); // nothing for this agent yet
        }
    }
}

function start(actions) {
    if (timer) return;
    console.log('[demo] Live activity started (demo agents call and serve tickets)');
    let running = false;
    timer = setInterval(async () => {
        if (running) return; // a slow tick must not overlap the next one
        running = true;
        try { await tick(actions); } catch (err) { console.error('[demo] simulator:', err.message); } finally { running = false; }
    }, TICK_MS);
}

function stop() {
    if (timer) clearInterval(timer);
    timer = null;
}

module.exports = { start, stop };
