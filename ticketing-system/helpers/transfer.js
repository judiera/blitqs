/**
 * Transfers between agents and services.
 *
 *   toAgent      the customer goes straight to one agent: TRANSFERRED, in that agent's
 *                "Transferred" list until they accept it.
 *   toService    the customer goes back to the queue of another service (NEW). They keep their
 *                arrival time, so they pass everyone who came after them. urgent = head of the
 *                queue. returnToMe = the agent wants the customer back afterwards (for example
 *                sent to the cash desk to pay, then back to finish the file).
 *   returnToOrigin  the agent of the second service sends the customer back. The ticket goes to
 *                the agent who asked for it as urgent: they get it at their next "Next". When a
 *                module says that agent is not connected (Pro presence), it heads the queue of
 *                their service instead.
 *
 * Queue order everywhere (calling the next customer, forecast, queue lists): urgent tickets
 * first, then by arrival time. `urgent` is cleared when an agent takes the ticket.
 */
const store = require('./memoryStore');
const logHistory = require('./logHistory');
const modules = require('./modules');

const STATUS = { NEW: 0, ASSIGNED: 1, HOLD: 2, TRANSFERRED: 3, CLOSED: 4, CANCELLED: 5 };
const OPEN = [STATUS.NEW, STATUS.ASSIGNED, STATUS.HOLD, STATUS.TRANSFERRED];

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

class TransferError extends Error {
    constructor(message, status = 400) { super(message); this.name = 'TransferError'; this.status = status; }
}

/** Queue order: urgent tickets first, otherwise unchanged (the store sorts by arrival). */
function urgentFirst(tickets) {
    return [...tickets].sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0));
}

async function openTicket(ticketID) {
    const ticket = await store.tickets.instance(ticketID);
    if (!ticket) throw new TransferError('Ticket not found', 404);
    if (!OPEN.includes(Number(ticket.statusID))) throw new TransferError('This ticket is already closed');
    return ticket;
}

/** Leaves the counter: no agent, not on screen, waiting again. */
function backToQueue(ticket) {
    ticket.statusID = STATUS.NEW;
    ticket.agentID = null;
    ticket.assignedAt = null;
    ticket.showingLabel = 0;
    ticket.screenId = null;
}

async function toAgent(ticketID, toAgentID, { byAgentID } = {}) {
    const ticket = await openTicket(ticketID);
    const agent = store.agents.get(toAgentID);
    if (!agent) throw new TransferError('Agent not found', 404);
    if (num(agent.agentID) === num(byAgentID)) throw new TransferError('Choose another agent');
    ticket.statusID = STATUS.TRANSFERRED;
    ticket.agentID = num(agent.agentID);
    ticket.urgent = false;
    await ticket.save();
    await logHistory(ticket.id, ticket.statusID, ticket.agentID, ticket.serviceID, 'ASSIGN');
    return ticket;
}

async function toService(ticketID, toServiceID, { urgent = false, returnToMe = false, byAgentID } = {}) {
    const ticket = await openTicket(ticketID);
    const service = store.services.get(toServiceID);
    if (!service) throw new TransferError('Service not found', 404);
    const fromServiceID = num(ticket.serviceID);
    const by = num(byAgentID);
    if (returnToMe && !by) throw new TransferError('Only an agent can ask to get the customer back');

    if (num(service.serviceCode) !== fromServiceID) {
        ticket.serviceID = num(service.serviceCode);
        await logHistory(ticket.id, ticket.statusID, ticket.agentID, ticket.serviceID, `SERVICE CHANGED: ${fromServiceID} -> ${num(service.serviceCode)}`);
    }
    if (returnToMe) {
        ticket.returnAgentID = by;
        ticket.returnServiceID = fromServiceID;
    }
    backToQueue(ticket);
    ticket.urgent = !!urgent;
    await ticket.save();
    await logHistory(ticket.id, ticket.statusID, null, ticket.serviceID, 'REQUEUE');
    if (urgent) await logHistory(ticket.id, ticket.statusID, null, ticket.serviceID, 'URGENT');
    if (returnToMe) await logHistory(ticket.id, ticket.statusID, by, ticket.serviceID, 'RETURN REQUESTED');
    return ticket;
}

/** { ticket, to: 'agent' | 'queue' } */
async function returnToOrigin(ticketID) {
    const ticket = await openTicket(ticketID);
    const agentID = num(ticket.returnAgentID);
    if (!agentID) throw new TransferError('Nobody asked to get this customer back');
    const agent = store.agents.get(agentID);
    const serviceID = num(ticket.returnServiceID) ?? num(ticket.serviceID);

    ticket.returnAgentID = null;
    ticket.returnServiceID = null;
    ticket.urgent = true;
    if (agent && modules.agentAvailable(modules.agentView(agent))) {
        ticket.statusID = STATUS.TRANSFERRED;
        ticket.agentID = agentID;
        ticket.showingLabel = 0;
        ticket.screenId = null;
        await ticket.save();
        await logHistory(ticket.id, ticket.statusID, agentID, ticket.serviceID, 'ASSIGN');
        await logHistory(ticket.id, ticket.statusID, agentID, ticket.serviceID, 'RETURNED');
        return { ticket, to: 'agent' };
    }
    // The agent is gone: head of the queue of their service, any colleague can take it
    const fromServiceID = num(ticket.serviceID);
    if (store.services.get(serviceID) && serviceID !== fromServiceID) {
        ticket.serviceID = serviceID;
        await logHistory(ticket.id, ticket.statusID, ticket.agentID, serviceID, `SERVICE CHANGED: ${fromServiceID} -> ${serviceID}`);
    }
    backToQueue(ticket);
    await ticket.save();
    await logHistory(ticket.id, ticket.statusID, null, ticket.serviceID, 'REQUEUE');
    await logHistory(ticket.id, ticket.statusID, null, ticket.serviceID, 'URGENT');
    return { ticket, to: 'queue' };
}

/** A customer sent back to this agent and not yet taken (served before the queue). */
function returnedFor(agentID) {
    const id = num(agentID);
    const [ticket] = store.tickets.filter(t => Number(t.statusID) === STATUS.TRANSFERRED && num(t.agentID) === id && t.urgent);
    return ticket || null;
}

module.exports = { STATUS, TransferError, urgentFirst, toAgent, toService, returnToOrigin, returnedFor };
