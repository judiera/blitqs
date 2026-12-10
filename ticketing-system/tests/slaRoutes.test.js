const store = require('../helpers/memoryStore');
const { readBody } = require('../routes/slas');

describe('SLA form validation', () => {
    beforeAll(() => {
        store.slas.seed([{ slaID: 1, slaName: 'Standard', maxWaitingTime: 15, maxResolvingTimeRegular: 30, maxResolvingTimePriority: 20 }]);
    });

    const full = { slaName: 'Gold', maxWaitingTime: '10', maxResolvingTimeRegular: 25, maxResolvingTimePriority: 12 };

    it('accepts a complete profile and turns the minutes into numbers', () => {
        expect(readBody(full)).toEqual({ values: { slaName: 'Gold', maxWaitingTime: 10, maxResolvingTimeRegular: 25, maxResolvingTimePriority: 12 } });
    });

    it('requires every field on creation', () => {
        expect(readBody({ slaName: 'Gold' }).error).toMatch(/Max waiting time/);
        expect(readBody({ ...full, slaName: '  ' }).error).toMatch(/name is required/);
    });

    it('refuses 0, decimals, text and more than a day', () => {
        for (const bad of [0, -1, 2.5, 'abc', '', null, 1441]) {
            expect(readBody({ ...full, maxWaitingTime: bad }).error).toMatch(/between 1 and 1440/);
        }
    });

    it('refuses a name already used (case-insensitive), except by the profile itself', () => {
        expect(readBody({ ...full, slaName: 'standard' }).error).toMatch(/already exists/);
        expect(readBody({ slaName: 'Standard' }, { partial: true, exceptId: 1 })).toEqual({ values: { slaName: 'Standard' } });
    });

    it('lets an update change only some fields', () => {
        expect(readBody({ maxWaitingTime: 8 }, { partial: true, exceptId: 1 })).toEqual({ values: { maxWaitingTime: 8 } });
    });
});
