const store = require('../helpers/memoryStore');
const { getTicketCounts } = require('../routes/tickets');
const { todayAt } = require('./setup/fakeDb');

const HOUR = 3600 * 1000;
let id = 0;
const ticket = (fields, createdAt = todayAt(HOUR)) => ({ id: ++id, number: id, createdAt, updatedAt: createdAt, ...fields });

describe('getTicketCounts', () => {
    beforeEach(() => {
        store.agents.seed([
            { agentID: 1, agentName: 'a1', agentCounter: 'C1', password: 'x', screenID: 1, serviceCodeList: [1, 2], priorityServiceCodeList: [3] },
        ]);
        store.tickets.seed([
            ticket({ statusID: 0, serviceID: 1 }),               // regular queue
            ticket({ statusID: 0, serviceID: 3 }),               // priority queue
            ticket({ statusID: 0, serviceID: 5 }),               // not this agent's service
            ticket({ statusID: 0, serviceID: 1 }, todayAt(-HOUR)), // yesterday: ignored
            ticket({ statusID: 4, serviceID: 1, agentID: 1 }),
            ticket({ statusID: 2, serviceID: 1, agentID: 1 }),
            ticket({ statusID: 5, serviceID: 2, agentID: 1 }),
            ticket({ statusID: 4, serviceID: 1, agentID: 2 }),   // other agent
        ]);
    });

    it('counts today\'s tickets for the agent', async () => {
        expect(await getTicketCounts(1)).toEqual({
            openTicketsCount: 3,
            regularQueueCount: 1,
            priorityQueueCount: 1,
            myQueueCount: 2,
            closedTicketsCount: 1,
            holdTicketsCount: 1,
            revokedTicketsCount: 1
        });
    });

    it('counts a ticket once when its service is in both lists', async () => {
        store.agents.seed([
            { agentID: 1, agentName: 'a1', agentCounter: 'C1', password: 'x', screenID: 1, serviceCodeList: [1, 3], priorityServiceCodeList: [3] },
        ]);
        const counts = await getTicketCounts(1);
        expect(counts.regularQueueCount + counts.priorityQueueCount).toBe(3);
        expect(counts.myQueueCount).toBe(2);
    });

    it('throws when the agent does not exist', async () => {
        await expect(getTicketCounts(999)).rejects.toThrow('Agent not found');
    });
});
