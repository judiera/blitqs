jest.mock('../helpers/logHistory');
const logHistory = require('../helpers/logHistory');
const store = require('../helpers/memoryStore');
const { assignTicket } = require('../routes/tickets');
const { fakeTicketWrites, todayAt } = require('./setup/fakeDb');

describe('assignTicket', () => {
    beforeEach(() => {
        fakeTicketWrites();
        store.tickets.seed([{ id: 1, number: 1, serviceID: 2, statusID: 0, createdAt: todayAt(1000), updatedAt: todayAt(1000) }]);
    });
    afterEach(() => jest.restoreAllMocks());

    it('assigns the ticket, shows it on the screen and updates memory', async () => {
        const ticket = await store.tickets.instance(1);
        const assigned = await assignTicket(ticket, 7, 'Counter 1', '3, 1');

        expect(assigned).toMatchObject({ statusID: 1, agentID: 7, counterName: 'Counter 1', screenId: '1,3', showingLabel: 1 });
        expect(assigned.showTime).toBeInstanceOf(Date);
        expect(assigned.assignedAt).toBeInstanceOf(Date); // SLA: start of resolving time
        expect(store.tickets.get(1)).toMatchObject({ statusID: 1, agentID: 7, showingLabel: 1 });
        expect(logHistory).toHaveBeenCalledWith(1, 1, 7, 2, 'ASSIGN');
    });

    it('shows the call on all screens when the counter has none', async () => {
        const ticket = await store.tickets.instance(1);
        const assigned = await assignTicket(ticket, 7, 'Counter 1', null);
        expect(assigned.screenId).toBeNull();
    });
});
