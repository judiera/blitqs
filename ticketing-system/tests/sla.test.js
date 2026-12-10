jest.mock('../helpers/logHistory');
const store = require('../helpers/memoryStore');
const { calculateTicketSLASync } = require('../helpers/slaHelper');

const MIN = 60000;
const NOW = new Date('2026-12-07T12:00:00');
const ago = (minutes) => new Date(NOW.getTime() - minutes * MIN);

// Default SLA: 15 min waiting, 30 min resolving (regular)
const ticket = (fields) => ({ id: 1, number: 1, serviceID: 1, isPriority: false, ...fields });

describe('calculateTicketSLASync', () => {
    beforeAll(() => {
        jest.useFakeTimers({ now: NOW });
        store.slas.seed([{ slaID: 1, slaName: 'Standard', maxWaitingTime: 15, maxResolvingTimeRegular: 30, maxResolvingTimePriority: 20 }]);
        store.services.seed([
            { serviceCode: 1, title_en: 'With SLA', slaID: 1 },
            { serviceCode: 2, title_en: 'SLA "None"', slaID: null }
        ]);
    });
    afterAll(() => jest.useRealTimers());

    it('counts waiting time while the ticket is in the queue', () => {
        const sla = calculateTicketSLASync(ticket({ statusID: 0, agentID: null, createdAt: ago(20), updatedAt: ago(20) }));
        expect(sla).toMatchObject({ waitingTimeElapsed: 20, isWaitingSLABreached: true, resolvingTimeElapsed: 0, isResolvingSLABreached: false });
    });

    it('stops waiting time at the assignment and counts resolving time from it', () => {
        const sla = calculateTicketSLASync(ticket({ statusID: 1, agentID: 7, createdAt: ago(40), assignedAt: ago(35), updatedAt: ago(35) }));
        expect(sla).toMatchObject({ waitingTimeElapsed: 5, isWaitingSLABreached: false, resolvingTimeElapsed: 35, isResolvingSLABreached: true });
    });

    it('a later update (hold, note...) does not restart the resolving time', () => {
        const sla = calculateTicketSLASync(ticket({ statusID: 2, agentID: 7, createdAt: ago(40), assignedAt: ago(35), updatedAt: ago(1) }));
        expect(sla.resolvingTimeElapsed).toBe(35);
        expect(sla.isResolvingSLABreached).toBe(true);
    });

    it('freezes the clocks of a closed ticket at its closing', () => {
        const sla = calculateTicketSLASync(ticket({ statusID: 4, agentID: 7, createdAt: ago(120), assignedAt: ago(110), updatedAt: ago(100) }));
        expect(sla).toMatchObject({ waitingTimeElapsed: 10, resolvingTimeElapsed: 10, isResolvingSLABreached: false });
    });

    it('a ticket cancelled from the queue only has waiting time, up to the cancellation', () => {
        const sla = calculateTicketSLASync(ticket({ statusID: 5, agentID: null, createdAt: ago(60), updatedAt: ago(50) }));
        expect(sla).toMatchObject({ waitingTimeElapsed: 10, resolvingTimeElapsed: 0, isResolvingSLABreached: false });
    });

    it('a finished hold does not count in the resolving time', () => {
        // assigned 40 min ago, 15 min on hold already done -> 25 min of resolving
        const sla = calculateTicketSLASync(ticket({ statusID: 1, agentID: 7, createdAt: ago(45), assignedAt: ago(40), updatedAt: ago(5), holdSeconds: 15 * 60 }));
        expect(sla).toMatchObject({ resolvingTimeElapsed: 25, isResolvingSLABreached: false });
    });

    it('a running hold pauses the resolving time', () => {
        // assigned 40 min ago, on hold for the last 20 min -> 20 min of resolving, frozen
        const sla = calculateTicketSLASync(ticket({ statusID: 2, agentID: 7, createdAt: ago(45), assignedAt: ago(40), updatedAt: ago(20), holdStartedAt: ago(20) }));
        expect(sla).toMatchObject({ resolvingTimeElapsed: 20, isResolvingSLABreached: false });
    });

    it('the status text follows the running clock: waiting, then resolving, then met', () => {
        const { getSLAStatusText } = require('../helpers/slaHelper');
        const text = (fields) => getSLAStatusText(calculateTicketSLASync(ticket(fields)));
        expect(text({ statusID: 0, agentID: null, createdAt: ago(5), updatedAt: ago(5) })).toMatch(/Waiting: 10m/);
        expect(text({ statusID: 1, agentID: 7, createdAt: ago(5), assignedAt: ago(2), updatedAt: ago(2) })).toMatch(/Resolving: 28m/);
        expect(text({ statusID: 4, agentID: 7, createdAt: ago(5), assignedAt: ago(2), updatedAt: ago(1) })).toMatch(/SLA met/);
    });

    it('a service with SLA "None" gives its tickets no SLA (no fallback to Standard)', () => {
        const sla = calculateTicketSLASync(ticket({ serviceID: 2, statusID: 0, agentID: null, createdAt: ago(90), updatedAt: ago(90) }));
        expect(sla).toMatchObject({ hasSLA: false, isWaitingSLABreached: false });
        expect(store.slaForService(2)).toBeNull();
        expect(store.slaForService(999)).toBeNull(); // unknown service
    });

    it('falls back to updatedAt for tickets assigned before assignedAt existed', () => {
        const sla = calculateTicketSLASync(ticket({ statusID: 1, agentID: 7, createdAt: ago(30), updatedAt: ago(10) }));
        expect(sla).toMatchObject({ waitingTimeElapsed: 20, resolvingTimeElapsed: 10 });
    });
});
