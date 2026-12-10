jest.mock('../helpers/logHistory');
const logHistory = require('../helpers/logHistory');
const store = require('../helpers/memoryStore');
const modules = require('../helpers/modules');
const transfer = require('../helpers/transfer');
const { assignNextTicketToAgent, assignTicket } = require('../routes/tickets');
const { fakeTicketWrites, todayAt } = require('./setup/fakeDb');

const MIN = 60 * 1000;
const NEW = 0, ASSIGNED = 1, TRANSFERRED = 3, CLOSED = 4;
const CUSTOMER_SERVICE = 1, CASH_DESK = 2;
const AGENT1 = 1, CASHIER = 2;

const agent = (agentID, services) => ({
    agentID, agentName: `agent ${agentID}`, agentCounter: `C${agentID}`, counterID: agentID, password: 'x',
    screenID: 1, serviceCodeList: services, priorityServiceCodeList: [], treatPriorityAsRegular: 'no',
});
const ticket = (id, fields, at) => ({ id, number: id, createdAt: todayAt(at), updatedAt: todayAt(at), ...fields });

describe('transfers', () => {
    beforeEach(() => {
        fakeTicketWrites();
        logHistory.mockClear();
        store.services.seed([
            { serviceCode: CUSTOMER_SERVICE, description: 'Customer service' },
            { serviceCode: CASH_DESK, description: 'Cash desk' },
        ]);
        store.agents.seed([agent(AGENT1, [CUSTOMER_SERVICE]), agent(CASHIER, [CASH_DESK]), agent(3, [CASH_DESK])]);
        store.tickets.seed([
            // The lost-SIM customer, with agent 1 since 9:00 (arrived 8:50)
            ticket(1, { serviceID: CUSTOMER_SERVICE, statusID: ASSIGNED, agentID: AGENT1, assignedAt: todayAt(9 * 60 * MIN) }, 530 * MIN),
            // Already waiting at the cash desk: arrived before and after the SIM customer
            ticket(2, { serviceID: CASH_DESK, statusID: NEW }, 520 * MIN),
            ticket(3, { serviceID: CASH_DESK, statusID: NEW }, 540 * MIN),
            // Waiting for agent 1's service
            ticket(4, { serviceID: CUSTOMER_SERVICE, statusID: NEW }, 545 * MIN),
        ]);
    });
    afterEach(() => { jest.restoreAllMocks(); modules._reset(); });

    it('to a service: back in the queue with the arrival time kept', async () => {
        const t = await transfer.toService(1, CASH_DESK, { byAgentID: AGENT1 });
        expect(t).toMatchObject({ statusID: NEW, serviceID: CASH_DESK, agentID: null, assignedAt: null, urgent: false });
        expect(t.returnAgentID ?? null).toBeNull();
        expect(logHistory).toHaveBeenCalledWith(1, ASSIGNED, AGENT1, CASH_DESK, `SERVICE CHANGED: ${CUSTOMER_SERVICE} -> ${CASH_DESK}`);
        // Ticket 2 came first, then the SIM customer (8:50) passes ticket 3 (9:00)
        expect((await assignNextTicketToAgent(CASHIER)).id).toBe(2);
        store.tickets.seed(store.tickets.filter().map(r => (r.id === 2 ? { ...r, statusID: CLOSED } : r)));
        expect((await assignNextTicketToAgent(CASHIER)).id).toBe(1);
    });

    it('to a service, urgent: head of the queue, cleared once taken', async () => {
        await transfer.toService(1, CASH_DESK, { urgent: true, byAgentID: AGENT1 });
        expect(logHistory).toHaveBeenCalledWith(1, NEW, null, CASH_DESK, 'URGENT');
        const taken = await assignNextTicketToAgent(CASHIER);
        expect(taken).toMatchObject({ id: 1, statusID: ASSIGNED, agentID: CASHIER, urgent: false });
    });

    it('send to the cash desk and back: the agent gets the customer at their next "Next"', async () => {
        await transfer.toService(1, CASH_DESK, { returnToMe: true, byAgentID: AGENT1 });
        expect(store.tickets.get(1)).toMatchObject({ returnAgentID: AGENT1, returnServiceID: CUSTOMER_SERVICE });
        expect(logHistory).toHaveBeenCalledWith(1, NEW, AGENT1, CASH_DESK, 'RETURN REQUESTED');

        // Agent 1 serves someone else meanwhile
        expect((await assignNextTicketToAgent(AGENT1)).id).toBe(4);
        // The cashier takes the payment (ticket 2 first), then sends the customer back
        store.tickets.seed(store.tickets.filter().map(r => (r.id === 2 ? { ...r, statusID: CLOSED } : r)));
        expect((await assignNextTicketToAgent(CASHIER)).id).toBe(1);
        const back = await transfer.returnToOrigin(1);
        expect(back.to).toBe('agent');
        expect(back.ticket).toMatchObject({ statusID: TRANSFERRED, agentID: AGENT1, urgent: true, returnAgentID: null, returnServiceID: null, serviceID: CASH_DESK });
        expect(transfer.returnedFor(AGENT1)).toMatchObject({ id: 1 });

        // Still serving ticket 4: "Next" gives ticket 4 back until it is finished
        expect((await assignNextTicketToAgent(AGENT1)).id).toBe(4);
        store.tickets.seed(store.tickets.filter().map(r => (r.id === 4 ? { ...r, statusID: CLOSED } : r)));
        const next = await assignNextTicketToAgent(AGENT1);
        expect(next).toMatchObject({ id: 1, statusID: ASSIGNED, agentID: AGENT1, urgent: false, counterName: 'C1' });
    });

    it('send back while the agent is not connected: head of the queue of their service', async () => {
        modules.setEdition('pro', () => true);
        modules.register({ id: 'presence', name: 'Presence', hooks: { agentAvailable: (a) => Number(a.agentID) !== AGENT1 } });
        await transfer.toService(1, CASH_DESK, { returnToMe: true, byAgentID: AGENT1 });
        const back = await transfer.returnToOrigin(1);
        expect(back.to).toBe('queue');
        expect(back.ticket).toMatchObject({ statusID: NEW, agentID: null, serviceID: CUSTOMER_SERVICE, urgent: true, returnAgentID: null });
        // Ticket 4 arrived later but the returned customer is served first
        store.agents.seed([agent(AGENT1, [CUSTOMER_SERVICE]), agent(CASHIER, [CASH_DESK]), agent(5, [CUSTOMER_SERVICE])]);
        expect((await assignNextTicketToAgent(5)).id).toBe(1);
    });

    it('to an agent: waits in their "Transferred" list (not taken by "Next")', async () => {
        const t = await transfer.toAgent(1, 3, { byAgentID: AGENT1 });
        expect(t).toMatchObject({ statusID: TRANSFERRED, agentID: 3, urgent: false });
        expect(logHistory).toHaveBeenCalledWith(1, TRANSFERRED, 3, CUSTOMER_SERVICE, 'ASSIGN');
        expect(transfer.returnedFor(3)).toBeNull();
        expect((await assignNextTicketToAgent(3)).id).toBe(2);
    });

    it('accepting a transferred ticket keeps the first taking (SLA) and sets the counter', async () => {
        await transfer.toAgent(1, 3, { byAgentID: AGENT1 });
        const accepted = await assignTicket(await store.tickets.instance(1), 3, 'C3', '1');
        expect(accepted).toMatchObject({ statusID: ASSIGNED, agentID: 3, counterName: 'C3', screenId: '1' });
        expect(new Date(accepted.assignedAt).getTime()).toBe(todayAt(9 * 60 * MIN).getTime());
    });

    it('refuses what makes no sense', async () => {
        await expect(transfer.toAgent(1, AGENT1, { byAgentID: AGENT1 })).rejects.toThrow('Choose another agent');
        await expect(transfer.toAgent(1, 99, { byAgentID: AGENT1 })).rejects.toThrow('Agent not found');
        await expect(transfer.toService(1, 99, { byAgentID: AGENT1 })).rejects.toThrow('Service not found');
        await expect(transfer.toService(1, CASH_DESK, { returnToMe: true })).rejects.toThrow('Only an agent');
        await expect(transfer.returnToOrigin(1)).rejects.toThrow('Nobody asked');
        store.tickets.seed([ticket(9, { serviceID: CASH_DESK, statusID: CLOSED }, 0)]);
        await expect(transfer.toService(9, CUSTOMER_SERVICE, {})).rejects.toThrow('already closed');
    });
});
