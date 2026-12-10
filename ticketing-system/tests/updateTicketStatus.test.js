jest.mock('../helpers/logHistory');
const logHistory = require('../helpers/logHistory');
const store = require('../helpers/memoryStore');
const { updateTicketStatus } = require('../routes/tickets');
const { fakeTicketWrites, todayAt } = require('./setup/fakeDb');

describe('updateTicketStatus', () => {
    beforeEach(() => {
        fakeTicketWrites();
        store.tickets.seed([{ id: 1, number: 1, serviceID: 1, statusID: 1, agentID: 1, createdAt: todayAt(1000), updatedAt: todayAt(1000) }]);
    });
    afterEach(() => jest.restoreAllMocks());

    it('changes the status, in memory too', async () => {
        const updated = await updateTicketStatus(1, 4);
        expect(updated.statusID).toBe(4);
        expect(store.tickets.get(1).statusID).toBe(4);
        expect(logHistory).toHaveBeenCalledWith(1, 4, 1, 1, 'STATUS UPDATE');
    });

    it('throws when the ticket does not exist', async () => {
        jest.spyOn(require('../models').Ticket, 'findByPk').mockResolvedValue(null); // not in memory -> DB
        await expect(updateTicketStatus(999, 4)).rejects.toThrow('Ticket not found');
    });
});
