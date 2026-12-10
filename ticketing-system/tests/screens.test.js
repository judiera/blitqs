const store = require('../helpers/memoryStore');
const { screenList, screensInclude, screensForAgent, firstScreen } = require('../helpers/screens');

describe('screen lists', () => {
    it('normalises lists', () => {
        expect(screenList([3, '1', 3])).toBe('1,3');
        expect(screenList('2; 10 ,1')).toBe('1,2,10');
        expect(screenList('')).toBeNull();
        expect(screenList(0)).toBeNull();        // legacy "no screen" = all screens
        expect(screenList(null)).toBeNull();
        expect(screenList(undefined)).toBeUndefined();
    });

    it('decides where a call is shown', () => {
        expect(screensInclude('1,3', 3)).toBe(true);
        expect(screensInclude('1,3', '2')).toBe(false);
        expect(screensInclude(null, 2)).toBe(true); // all screens
        expect(screensInclude(0, 2)).toBe(true);    // old tickets
        expect(screensInclude(2, '2')).toBe(true);  // old single screen
        expect(screensInclude('1,3', 0)).toBe(true);   // display numbered 0 = all calls
        expect(screensInclude('1,3', '0')).toBe(true);
        expect(screensInclude('1,3', ' 03 ')).toBe(true); // "03" is screen 3
    });

    it('takes the screens of the agent\'s counter', () => {
        store.counters.seed([{ id: 5, name: 'Caisse 1', screenID: '2,4', isActive: true }, { id: 6, name: 'Caisse 2', screenID: null, isActive: true }]);
        expect(screensForAgent({ counterID: 5, screenID: 9 })).toBe('2,4');
        expect(screensForAgent({ counterID: 6, screenID: 9 })).toBeNull();
        expect(screensForAgent({ counterID: null, screenID: 0 })).toBeNull();
        expect(firstScreen('2,4')).toBe(2);
        expect(firstScreen(null)).toBe(0);
    });
});
