jest.mock('../helpers/logHistory');
const logHistory = require('../helpers/logHistory');
const store = require('../helpers/memoryStore');
const { createTicket } = require('../routes/tickets');
const { fakeTicketWrites, todayAt } = require('./setup/fakeDb');

const HOUR = 3600 * 1000;

describe('createTicket', () => {
    beforeEach(() => {
        fakeTicketWrites();
        store.services.seed([{ serviceCode: 1, description: 'Service 1' }, { serviceCode: 2, description: 'Service 2' }]);
        store.tickets.seed([]);
    });
    afterEach(() => jest.restoreAllMocks());

    it('starts at 1 when no ticket was taken today', async () => {
        const ticket = await createTicket(1);
        expect(ticket.number).toBe(1);
        expect(ticket.statusID).toBe(0);
        expect(logHistory).toHaveBeenCalledWith(ticket.id, 0, null, 1, 'CREATE');
        expect(store.tickets.get(ticket.id)).toMatchObject({ number: 1, serviceID: 1 });
    });

    it('continues after the highest number taken today', async () => {
        store.tickets.seed([
            { id: 1, number: 7, serviceID: 1, statusID: 4, createdAt: todayAt(HOUR), updatedAt: todayAt(HOUR) },
            { id: 2, number: 9, serviceID: 2, statusID: 0, createdAt: todayAt(HOUR), updatedAt: todayAt(HOUR) },
        ]);
        expect((await createTicket(1)).number).toBe(10);
    });

    it('restarts at local midnight, not UTC midnight', async () => {
        store.tickets.seed([
            // Yesterday, one minute before local midnight: does not count
            { id: 1, number: 40, serviceID: 1, statusID: 0, createdAt: todayAt(-60000), updatedAt: todayAt(-60000) },
        ]);
        expect((await createTicket(1)).number).toBe(1);

        // A ticket taken right after local midnight belongs to today
        store.tickets.seed([
            { id: 1, number: 40, serviceID: 1, statusID: 0, createdAt: todayAt(-60000), updatedAt: todayAt(-60000) },
            { id: 2, number: 3, serviceID: 1, statusID: 0, createdAt: todayAt(1), updatedAt: todayAt(1) },
        ]);
        expect((await createTicket(1)).number).toBe(4);
    });

    it('never gives the same number to simultaneous requests', async () => {
        const tickets = await Promise.all(Array.from({ length: 20 }, (_, i) => createTicket(1 + (i % 2))));
        const numbers = tickets.map(t => t.number).sort((a, b) => a - b);
        expect(numbers).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    });

    it('keeps working after a failed creation', async () => {
        await expect(createTicket(999)).rejects.toThrow('Service not found: 999');
        await expect(createTicket(undefined)).rejects.toThrow('serviceID is required');
        expect((await createTicket(1)).number).toBe(1);
    });
});
