const store = require('../helpers/memoryStore');
const { buildTicketDetails } = require('../helpers/ticketDetails');

const T0 = new Date('2026-12-07T09:00:00').getTime();
const at = (minutes) => new Date(T0 + minutes * 60000);
let nextId = 1;
const row = (minutes, statusID, agentID, message, newServiceID = 2) =>
    ({ id: nextId++, ticketID: 1, statusID, agentID, newServiceID, message, createdAt: at(minutes) });

describe('buildTicketDetails', () => {
    beforeAll(() => {
        store.agents.seed([
            { agentID: 1, agentName: 'Alice', password: 'x', serviceCodeList: [], priorityServiceCodeList: [] },
            { agentID: 2, agentName: 'Bob', password: 'x', serviceCodeList: [], priorityServiceCodeList: [] },
            { agentID: 3, agentName: 'Chloé', password: 'x', serviceCodeList: [], priorityServiceCodeList: [] }
        ]);
        store.services.seed([
            { serviceCode: 1, title_en: 'Accounts', title_fr: 'Comptes', title_mg: 'Kaonty', hasChild: true },
            { serviceCode: 2, title_en: 'Open an account', title_fr: 'Ouvrir', title_mg: 'Sokafy', parent: 1, slaID: 1 },
            { serviceCode: 3, title_en: 'Loans', title_fr: 'Prêts', title_mg: 'Indram-bola', slaID: 1 }
        ]);
        store.slas.seed([{ slaID: 1, slaName: 'Standard', maxWaitingTime: 15, maxResolvingTimeRegular: 30, maxResolvingTimePriority: 20 }]);
        store.wrapUpCodes.seed([{ id: 10, N1: 'Account', N2: 'Opening', N3: 'Done' }]);
    });

    // Created 09:00, waits 10 min, Alice serves, hold twice, transfer to Bob, back to queue,
    // Chloé takes it, transfer to Bob again, service changed, closed at 10:00.
    const history = [
        row(0, 0, null, 'CREATE'),
        row(10, 1, 1, 'ASSIGN'),
        row(10, 1, 1, 'SCREEN CALL'),
        row(11, 1, 1, 'SHOWED'),
        row(15, 2, 1, 'STATUS UPDATE'),   // hold 1: 5 min
        row(20, 1, 1, 'STATUS UPDATE'),
        row(22, 2, 1, 'STATUS UPDATE'),   // hold 2: 3 min
        row(25, 1, 1, 'STATUS UPDATE'),
        row(30, 3, 1, 'STATUS UPDATE'),   // transfer Alice -> Bob, pending 2 min
        row(30, 3, 2, 'ASSIGN'),
        row(32, 1, 2, 'STATUS UPDATE'),
        row(35, 0, null, 'REQUEUE'),      // back in the queue 5 min
        row(40, 1, 3, 'ASSIGN'),
        row(45, 3, 3, 'STATUS UPDATE'),   // transfer Chloé -> Bob
        row(45, 3, 2, 'ASSIGN'),
        row(46, 1, 2, 'STATUS UPDATE'),
        row(50, 1, 2, 'SERVICE CHANGED: 2 -> 3', 3),
        row(60, 4, 2, 'STATUS UPDATE')
    ];
    const ticket = {
        id: 1, number: 12, serviceID: 3, statusID: 4, agentID: 2, counterName: 'Counter 2', screenId: '1',
        isPriority: false, createdAt: at(0), updatedAt: at(60), assignedAt: at(40), holdSeconds: 0, holdStartedAt: null
    };

    let details;
    beforeAll(() => {
        details = buildTicketDetails(ticket, {
            history,
            wrapUps: [{ id: 1, ticketID: 1, wrapUpCodeID: 10, createdAt: at(60) }],
            comments: [{ id: 1, ticketID: 1, agentID: 2, text: 'Client needs a guarantor', createdAt: at(55) }]
        }, at(90));
    });

    it('finds every transfer, with who gave and who received', () => {
        expect(details.transfers.map(t => [t.from.agentName, t.to.agentName])).toEqual([['Alice', 'Bob'], ['Chloé', 'Bob']]);
    });

    it('lists every agent who had the ticket, in order', () => {
        expect(details.handlers.map(h => h.agent.agentName)).toEqual(['Alice', 'Bob', 'Chloé', 'Bob']);
    });

    it('adds up the time spent in each status over several holds and transfers', () => {
        expect(details.times).toMatchObject({
            waitingSeconds: (10 + 5) * 60,          // before Alice + back in queue
            holdSeconds: (5 + 3) * 60,
            transferPendingSeconds: (2 + 1) * 60,
            servingSeconds: (5 + 2 + 5 + 3 + 5 + 14) * 60,
            totalSeconds: 60 * 60,                   // stops at the closing, not "now"
            closedAt: at(60).toISOString(),
            firstTakenAt: at(10).toISOString(),
            firstCalledAt: at(10).toISOString()
        });
    });

    it('describes service changes, the service path, wrap-up codes and comments', () => {
        expect(details.serviceChanges[0]).toMatchObject({ from: { name: 'Open an account' }, to: { name: 'Loans' }, by: { agentName: 'Bob' } });
        expect(details.service).toMatchObject({ name: 'Loans', path: [] });
        expect(details.history.find(e => e.type === 'created').service).toMatchObject({ name: 'Open an account', path: ['Accounts'] });
        expect(details.wrapUpCodes[0]).toMatchObject({ id: 10, N1: 'Account', N2: 'Opening', N3: 'Done' });
        expect(details.comments[0]).toMatchObject({ text: 'Client needs a guarantor', author: { agentName: 'Bob' } });
        expect(details.history).toHaveLength(history.length);
    });
});
