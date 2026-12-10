jest.mock('../helpers/logHistory');
const store = require('../helpers/memoryStore');
const numbering = require('../helpers/numbering');
const { createTicket } = require('../routes/tickets');
const { fakeTicketWrites, todayAt } = require('./setup/fakeDb');

// Tokens and prefix numbering are the Pro "numbering" module: on for these tests
const modules = require('../helpers/modules');
modules.register({ id: 'numbering' });
modules.setEdition('test', () => true);

const HOUR = 3600 * 1000;
const setPrefs = (prefs) => store.preferences.seed(Object.entries(prefs).map(([key, value]) => ({ key, value })));

// 1 Caisse (A), 2 Conseil (B), 3 Sans préfixe, 4 sous-service de 1 sans préfixe (hérite A), 5 sous-service de 1 avec C
const SERVICES = [
    { serviceCode: 1, description: 'Caisse', prefix: 'A' },
    { serviceCode: 2, description: 'Conseil', prefix: 'B' },
    { serviceCode: 3, description: 'Accueil', prefix: null },
    { serviceCode: 4, description: 'Retrait', parent: 1, prefix: null },
    { serviceCode: 5, description: 'Change', parent: 1, prefix: 'C' },
];

describe('numbering helpers', () => {
    it('cleans prefixes: 1 to 3 letters, upper case, empty = none', () => {
        expect(numbering.cleanPrefix('a')).toBe('A');
        expect(numbering.cleanPrefix(' vip ')).toBe('VIP');
        expect(numbering.cleanPrefix('')).toBeNull();
        expect(numbering.cleanPrefix(null)).toBeNull();
        expect(numbering.cleanPrefix(undefined)).toBeNull();
        expect(numbering.cleanPrefix('ABCD')).toBeUndefined();
        expect(numbering.cleanPrefix('A1')).toBeUndefined();
        expect(numbering.cleanPrefix('A-')).toBeUndefined();
    });

    it('reads the choice from queueMode and ticketNumbering', () => {
        setPrefs({});
        expect(numbering.numberingChoice()).toBe('plain');
        setPrefs({ ticketNumbering: 'perPrefix' });
        expect(numbering.numberingChoice()).toBe('perPrefix');
        setPrefs({ ticketNumbering: 'nonsense' });
        expect(numbering.numberingChoice()).toBe('plain');
        setPrefs({ queueMode: 'token', ticketNumbering: 'global' });
        expect(numbering.numberingChoice()).toBe('token');
    });

    it('takes the prefix of the nearest ancestor that has one', () => {
        store.services.seed(SERVICES);
        expect(numbering.servicePrefix(1)).toBe('A');
        expect(numbering.servicePrefix(4)).toBe('A');
        expect(numbering.servicePrefix(5)).toBe('C');
        expect(numbering.servicePrefix(3)).toBeNull();
    });
});

describe('createTicket numbering', () => {
    beforeEach(() => {
        fakeTicketWrites();
        store.services.seed(SERVICES);
        store.tickets.seed([]);
    });
    afterEach(() => {
        jest.restoreAllMocks();
        setPrefs({});
    });

    const labels = async (...services) => {
        const out = [];
        for (const s of services) out.push((await createTicket(s)).label);
        return out;
    };

    it('2 - plain: one sequence, no prefix', async () => {
        setPrefs({ ticketNumbering: 'plain' });
        expect(await labels(1, 2, 3, 1)).toEqual(['1', '2', '3', '4']);
        const t = await createTicket(2);
        expect(t).toMatchObject({ number: 5, prefix: null, label: '5' });
    });

    it('3 - global: one sequence, with the service prefix', async () => {
        setPrefs({ ticketNumbering: 'global' });
        expect(await labels(1, 2, 1, 3, 4, 5)).toEqual(['A1', 'B2', 'A3', '4', 'A5', 'C6']);
    });

    it('4 - per prefix: one sequence per prefix (services without one share theirs)', async () => {
        setPrefs({ ticketNumbering: 'perPrefix' });
        expect(await labels(1, 2, 1, 3, 4, 2, 3, 5)).toEqual(['A1', 'B1', 'A2', '1', 'A3', 'B2', '2', 'C1']);
        expect(store.tickets.get((await createTicket(4)).id)).toMatchObject({ number: 4, prefix: 'A', label: 'A4' });
    });

    it('per prefix: restarts at midnight and continues after today\'s highest of the prefix', async () => {
        setPrefs({ ticketNumbering: 'perPrefix' });
        store.tickets.seed([
            { id: 1, number: 30, prefix: 'A', label: 'A30', serviceID: 1, statusID: 4, createdAt: todayAt(-60000), updatedAt: todayAt(-60000) },
            { id: 2, number: 7, prefix: 'A', label: 'A7', serviceID: 1, statusID: 4, createdAt: todayAt(HOUR), updatedAt: todayAt(HOUR) },
            { id: 3, number: 12, prefix: 'B', label: 'B12', serviceID: 2, statusID: 0, createdAt: todayAt(HOUR), updatedAt: todayAt(HOUR) },
        ]);
        expect(await labels(1, 2, 5)).toEqual(['A8', 'B13', 'C1']);
    });

    it('per prefix: simultaneous requests never share a number', async () => {
        setPrefs({ ticketNumbering: 'perPrefix' });
        const tickets = await Promise.all(Array.from({ length: 20 }, (_, i) => createTicket(i % 2 ? 1 : 2)));
        const a = tickets.filter(t => t.prefix === 'A').map(t => t.number).sort((x, y) => x - y);
        const b = tickets.filter(t => t.prefix === 'B').map(t => t.number).sort((x, y) => x - y);
        expect(a).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
        expect(b).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
    });

    it('a ticket keeps its prefix when the service prefix changes later', async () => {
        setPrefs({ ticketNumbering: 'global' });
        const first = await createTicket(1);
        store.services.seed(SERVICES.map(s => (s.serviceCode === 1 ? { ...s, prefix: 'Z' } : s)));
        const second = await createTicket(1);
        expect(store.tickets.get(first.id).label).toBe('A1');
        expect(second.label).toBe('Z2');
    });
});

describe('Community edition (no Pro numbering module)', () => {
    afterAll(() => { modules.register({ id: 'numbering' }); modules.setEdition('test', () => true); });
    it('numbers printed tickets 1, 2, 3 whatever was chosen before', () => {
        modules._reset();
        store.preferences.seed([{ key: 'ticketNumbering', value: 'perPrefix' }, { key: 'queueMode', value: 'token' }]);
        expect(numbering.ticketNumbering()).toBe('plain');
        expect(numbering.numberingChoice()).toBe('plain');
        expect(numbering.allowedChoices()).toEqual(['plain']);
        modules.register({ id: 'numbering' });
        modules.setEdition('test', () => true);
        expect(numbering.numberingChoice()).toBe('token');
    });
});
