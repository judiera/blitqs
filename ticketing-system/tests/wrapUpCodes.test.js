const store = require('../helpers/memoryStore');
const { readBody } = require('../routes/wrapUpCodes');

describe('wrap-up code form validation', () => {
    beforeAll(() => {
        store.wrapUpCodes.seed([
            { id: 1, N1: 'Account', N2: 'Opening', N3: 'NA', isActive: true },
            { id: 2, N1: 'Account', N2: 'NA', N3: 'NA', isActive: true }
        ]);
    });

    it('stores empty levels as NA and trims the text', () => {
        expect(readBody({ N1: '  Loan ', N2: '', N3: null })).toEqual({ values: { N1: 'Loan', N2: 'NA', N3: 'NA' } });
    });

    it('requires a category, and a subcategory before a detail', () => {
        expect(readBody({ N1: ' ', N2: 'x' }).error).toMatch(/category is required/);
        expect(readBody({ N1: 'Loan', N3: 'Done' }).error).toMatch(/detail needs a subcategory/);
    });

    it('refuses the same three levels twice (case-insensitive), except for the code itself', () => {
        expect(readBody({ N1: 'account', N2: 'OPENING' }).error).toMatch(/already exists \(code #1\)/);
        expect(readBody({ N1: 'Account', N2: 'Opening' }, store.wrapUpCodes.get(1))).toEqual({ values: { N1: 'Account', N2: 'Opening', N3: 'NA' } });
    });

    it('on update, keeps the levels that are not sent and reads isActive', () => {
        expect(readBody({ N3: 'Done', isActive: false }, store.wrapUpCodes.get(1)))
            .toEqual({ values: { N1: 'Account', N2: 'Opening', N3: 'Done', isActive: false } });
    });
});
