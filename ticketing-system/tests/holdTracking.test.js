jest.mock('../helpers/logHistory');
const store = require('../helpers/memoryStore');
const { assignTicket, updateTicketStatus, requeueTicket } = require('../routes/tickets');
const { fakeTicketWrites, todayAt } = require('./setup/fakeDb');

const MIN = 60000;
const NOW = new Date('2026-12-07T12:00:00');

describe('HOLD pauses the resolving time (Ticket beforeSave hook)', () => {
    beforeEach(() => {
        jest.useFakeTimers({ now: NOW });
        fakeTicketWrites();
        store.tickets.seed([{ id: 1, number: 1, serviceID: 2, statusID: 0, createdAt: todayAt(1000), updatedAt: todayAt(1000) }]);
    });
    afterEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    const later = (minutes) => jest.setSystemTime(new Date(Date.now() + minutes * MIN));

    it('starts a pause on HOLD and adds it up on resume, in memory too', async () => {
        await assignTicket(await store.tickets.instance(1), 7, 'Counter 1', null);
        later(5);
        const held = await updateTicketStatus(1, 2);
        expect(held.holdStartedAt).toEqual(new Date(Date.now()));
        later(10);
        await updateTicketStatus(1, 1);
        later(3);
        await updateTicketStatus(1, 2);
        later(2);
        await updateTicketStatus(1, 4); // closed straight from hold: the pause ends too

        const row = store.tickets.get(1);
        expect(row.holdSeconds).toBe(12 * 60);
        expect(row.holdStartedAt).toBeNull();
    });

    it('a status change that is not HOLD leaves the counters alone', async () => {
        await assignTicket(await store.tickets.instance(1), 7, 'Counter 1', null);
        later(5);
        await updateTicketStatus(1, 3);
        expect(store.tickets.get(1)).toMatchObject({ holdSeconds: 0, holdStartedAt: null });
    });

    it('back in the queue: earlier holds no longer count', async () => {
        await assignTicket(await store.tickets.instance(1), 7, 'Counter 1', null);
        await updateTicketStatus(1, 2);
        later(10);
        await updateTicketStatus(1, 1);
        expect(store.tickets.get(1).holdSeconds).toBe(600);

        await requeueTicket(1);
        expect(store.tickets.get(1)).toMatchObject({ holdSeconds: 0, holdStartedAt: null, assignedAt: null });
    });
});
