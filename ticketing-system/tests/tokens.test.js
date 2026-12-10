jest.mock('../helpers/logHistory');
const store = require('../helpers/memoryStore');
const tokens = require('../helpers/tokens');
const { createTicket } = require('../routes/tickets');
const { readBody, missingInRange } = require('../routes/tokens');
const { fakeTicketWrites, todayAt } = require('./setup/fakeDb');

// Tokens and prefix numbering are the Pro "numbering" module: on for these tests
const modules = require('../helpers/modules');
modules.register({ id: 'numbering' });
modules.setEdition('test', () => true);

const HOUR = 3600 * 1000;
const setMode = (mode) => store.preferences.seed(mode ? [{ key: 'queueMode', value: mode }] : []);
const ticket = (id, tokenID, statusID, at = todayAt(HOUR)) =>
    ({ id, number: 100 + id, serviceID: 1, statusID, tokenID, createdAt: at, updatedAt: at });

beforeEach(() => {
    store.services.seed([{ serviceCode: 1, description: 'Service 1' }]);
    store.tokens.seed([
        { id: 1, number: 12, isActive: true },
        { id: 2, number: 57, isActive: true },
        { id: 3, number: 3, isActive: false, note: 'lost' },
    ]);
    store.tickets.seed([]);
    setMode(null);
});
afterEach(() => jest.restoreAllMocks());

describe('queue mode', () => {
    it('is ticket by default and for unknown values', () => {
        expect(tokens.queueMode()).toBe('ticket');
        setMode('bogus');
        expect(tokens.queueMode()).toBe('ticket');
        setMode(' Token ');
        expect(tokens.queueMode()).toBe('token');
    });
});

describe('token state', () => {
    it('is in use only while an open ticket of today holds it', () => {
        store.tickets.seed([
            ticket(1, 1, 2),                    // token 12 on HOLD today: in use
            ticket(2, 2, 4),                    // token 57 closed today: free
            ticket(3, 2, 0, todayAt(-HOUR)),    // token 57 open since yesterday: ignored
        ]);
        const states = Object.fromEntries(store.tokens.all().map(t => [t.number, tokens.withState(t)]));
        expect(states[12]).toMatchObject({ state: 'inUse', ticket: { id: 1, statusID: 2 } });
        expect(states[57]).toMatchObject({ state: 'free', ticket: null });
        expect(states[3]).toMatchObject({ state: 'inactive' });
    });
});

describe('createTicket in token mode', () => {
    beforeEach(() => { fakeTicketWrites(); setMode('token'); });

    it('gives the ticket the token number, in any order', async () => {
        const a = await createTicket(1, { tokenNumber: '057' });
        const b = await createTicket(1, { tokenNumber: 12 });
        expect(a).toMatchObject({ number: 57, tokenID: 2, statusID: 0 });
        expect(b).toMatchObject({ number: 12, tokenID: 1 });
    });

    it('refuses a missing, unknown or disabled token', async () => {
        await expect(createTicket(1)).rejects.toMatchObject({ code: 'TOKEN_REQUIRED', status: 400 });
        await expect(createTicket(1, { tokenNumber: 99 })).rejects.toMatchObject({ code: 'TOKEN_UNKNOWN' });
        await expect(createTicket(1, { tokenNumber: 'abc' })).rejects.toMatchObject({ code: 'TOKEN_UNKNOWN' });
        await expect(createTicket(1, { tokenNumber: 3 })).rejects.toMatchObject({ code: 'TOKEN_INACTIVE' });
    });

    it('refuses a token in use, and accepts it again once the ticket is closed', async () => {
        const first = await createTicket(1, { tokenNumber: 57 });
        await expect(createTicket(1, { tokenNumber: 57 }))
            .rejects.toMatchObject({ code: 'TOKEN_IN_USE', status: 409, ticket: { id: first.id } });

        const saved = await store.tickets.instance(first.id);
        saved.statusID = 4;
        await saved.save();
        expect((await createTicket(1, { tokenNumber: 57 })).number).toBe(57);
    });

    it('never gives the same token to simultaneous requests', async () => {
        const results = await Promise.allSettled(Array.from({ length: 5 }, () => createTicket(1, { tokenNumber: 12 })));
        expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
        expect(results.filter(r => r.status === 'rejected').every(r => r.reason.code === 'TOKEN_IN_USE')).toBe(true);
    });
});

describe('createTicket in ticket mode', () => {
    beforeEach(() => fakeTicketWrites());

    it('numbers as before and refuses a token number', async () => {
        expect(await createTicket(1)).toMatchObject({ number: 1, tokenID: null });
        await expect(createTicket(1, { tokenNumber: 12 })).rejects.toMatchObject({ code: 'TOKEN_MODE_OFF', status: 409 });
    });
});

describe('token form validation', () => {
    it('requires a whole number in range, not already used', () => {
        expect(readBody({ number: ' 42 ', note: ' spare ' })).toEqual({ values: { number: 42, note: 'spare' } });
        expect(readBody({ number: 0 }).error).toMatch(/whole number/);
        expect(readBody({ number: '4.5' }).error).toMatch(/whole number/);
        expect(readBody({}).error).toMatch(/whole number/);
        expect(readBody({ number: 57 }).error).toMatch(/Token 57 already exists/);
    });

    it('on update, keeps the number when not sent or unchanged', () => {
        const current = store.tokens.get(2);
        expect(readBody({ isActive: false, note: '' }, current)).toEqual({ values: { isActive: false, note: null } });
        expect(readBody({ number: 57 }, current)).toEqual({ values: {} });
        expect(readBody({ number: 12 }, current).error).toMatch(/Token 12 already exists/);
    });

    it('generates only the missing numbers of a range', () => {
        expect(missingInRange(1, 13)).toMatchObject({ skipped: 2 });
        expect(missingInRange(1, 13).numbers).toHaveLength(11);
        expect(missingInRange(10, 1).error).toMatch(/greater/);
        expect(missingInRange(1, 6000).error).toMatch(/At most/);
    });
});
