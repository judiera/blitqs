/**
 * Stand-in for MySQL writes. Ticket.create / ticket.save are replaced, but they still run
 * the model hooks (ticket.save: before and after), so model logic runs and the real
 * in-memory store (helpers/memoryStore.js) is updated exactly as in production.
 * Ticket.create waits one tick before its hook, like a real INSERT round
 * trip, so a creation race would show.
 */
const db = require('../../models');

let nextId = 1000;

function fakeTicketWrites() {
    jest.spyOn(db.Ticket, 'create').mockImplementation(async (values) => {
        const now = new Date();
        const ticket = db.Ticket.build(values); // applies model defaults, like the real create
        Object.assign(ticket.dataValues, { id: ++nextId, createdAt: now, updatedAt: now });
        ticket.isNewRecord = false;
        await new Promise(resolve => setImmediate(resolve));
        await db.Ticket.runHooks('afterCreate', ticket, {});
        return ticket;
    });
    jest.spyOn(db.Ticket.prototype, 'save').mockImplementation(async function save() {
        await db.Ticket.runHooks('beforeUpdate', this, {});
        await db.Ticket.runHooks('beforeSave', this, {});
        this.updatedAt = new Date();
        await db.Ticket.runHooks('afterUpdate', this, {});
        return this;
    });
}

/** Local midnight of today, shifted by `ms`. */
const todayAt = (ms = 0) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return new Date(d.getTime() + ms);
};

module.exports = { fakeTicketWrites, todayAt };
