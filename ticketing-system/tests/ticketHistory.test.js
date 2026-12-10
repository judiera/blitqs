const db = require('../models');

describe('TicketHistory', () => {
    it('accepts entries without an agent (CREATE, REQUEUE, SHOWED of unassigned tickets)', async () => {
        const entry = db.TicketHistory.build({ ticketID: 1, statusID: 0, agentID: null, newServiceID: 1, message: 'CREATE' });
        await expect(entry.validate()).resolves.toBeDefined();
    });
});
