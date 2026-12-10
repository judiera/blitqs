const db = require('../models');
const store = require('../helpers/memoryStore');
const { normalizeRows, importHandler } = require('../helpers/importCommon');
const servicesRouter = require('../routes/services');
const { planImport: planWrapUps } = require('../routes/wrapUpCodes');
const { planImport: planAgents } = require('../routes/agents');
const { detectType } = require('../routes/branding');

const rows = (list) => normalizeRows(list).rows;

beforeEach(() => {
    store.services.seed([
        { serviceCode: 1, title_fr: 'Recharge', description: 'Recharge', parent: null, hasChild: 'yes', pictureColor: '#4caf50', displayType: 'list' },
        { serviceCode: 2, title_fr: 'Forfaits', description: 'Forfaits', parent: 1, hasChild: 'no', pictureColor: '#4caf50', displayType: 'list' },
    ]);
    store.slas.seed([{ slaID: 3, slaName: 'Standard', maxWaitingTime: 10, maxResolvingTimeRegular: 10, maxResolvingTimePriority: 5 }]);
    store.wrapUpCodes.seed([{ id: 1, N1: 'Account', N2: 'Opening', N3: 'NA', isActive: true }]);
    store.counters.seed([{ id: 1, name: 'Caisse 1', isActive: true }, { id: 2, name: 'Caisse 2', isActive: true }]);
    store.agents.seed([
        { agentID: 1, agentName: 'admin', password: 'x', role: 'admin', roleId: 1, agentCounter: 'none', serviceCodeList: [], priorityServiceCodeList: [] },
        { agentID: 2, agentName: 'Hery', password: 'x', role: 'agent', roleId: 2, agentCounter: 'none', serviceCodeList: [2], priorityServiceCodeList: [] },
    ]);
});
afterEach(() => jest.restoreAllMocks());

describe('import rows', () => {
    it('normalises headers (case, accents, spaces) and trims values', () => {
        expect(rows([{ ' Title FR ': ' A ', 'Catégorie': 'x' }])).toEqual([{ title_fr: 'A', categorie: 'x' }]);
        expect(normalizeRows([]).error).toMatch(/no data row/);
        expect(normalizeRows('x').error).toMatch(/must be a list/);
    });
});

describe('services import plan', () => {
    const plan = (list) => servicesRouter.serviceImport.plan(rows(list));

    it('creates, updates by code, and resolves SLA names', () => {
        const [created, updated] = plan([
            { code: '', title_fr: 'Caisse', sla: 'standard', color: '' },
            { code: '2', parent_code: '1', title_en: 'Data plans', display: 'GRID', picture: 'icon:wifi' },
        ]);
        expect(created).toMatchObject({ row: 2, action: 'create', label: 'Caisse' });
        expect(created.values).toMatchObject({ slaID: 3, pictureColor: '#4caf50', displayType: 'list', parent: null, description: 'Caisse' });
        expect(updated).toMatchObject({ row: 3, action: 'update', code: 2 });
        expect(updated.values).toMatchObject({ parent: 1, displayType: 'grid', picturePath: 'icon:wifi', title_fr: null });
    });

    it('accepts a parent given later in the same file', () => {
        const result = plan([
            { code: '11', parent_code: '10', title_fr: 'Child' },
            { code: '10', title_fr: 'Folder' },
        ]);
        expect(result.map(r => r.error)).toEqual([undefined, undefined]);
    });

    it('reports bad values line by line', () => {
        const result = plan([
            { code: 'x', title_fr: 'A' },
            { code: '20' },
            { title_fr: 'B', sla: 'Gold' },
            { title_fr: 'C', color: 'red' },
            { title_fr: 'D', display: 'table' },
            { title_fr: 'E', picture: 'C:\\logo.png' },
            { title_fr: 'F', parent_code: '99' },
        ]);
        expect(result.map(r => r.error)).toEqual([
            expect.stringMatching(/positive whole number/),
            expect.stringMatching(/At least one title/),
            expect.stringMatching(/SLA "Gold" does not exist/),
            expect.stringMatching(/Invalid color/),
            expect.stringMatching(/list" or "grid/),
            expect.stringMatching(/Invalid picture/),
            expect.stringMatching(/Parent 99 does not exist/),
        ]);
    });

    it('refuses duplicate codes, loops, and children of a line in error', () => {
        const result = plan([
            { code: '30', title_fr: 'A' },
            { code: '30', title_fr: 'B' },
            { code: '1', parent_code: '2', title_fr: 'Loop' }, // 2 is inside 1
            { code: '40', title_fr: 'Bad', color: 'x' },
            { code: '41', parent_code: '40', title_fr: 'Orphan' },
        ]);
        expect(result[1].error).toMatch(/already used on line 2/);
        expect(result[2].error).toMatch(/Circular/);
        expect(result[4].error).toMatch(/Parent 40 does not exist/);
    });

    it('applies parents before children and recomputes folders', async () => {
        const order = [];
        jest.spyOn(db.Services, 'create').mockImplementation(async (v) => { order.push(v.serviceCode); return { serviceCode: v.serviceCode || 77 }; });
        jest.spyOn(db.Services, 'update').mockResolvedValue([1]);
        const results = servicesRouter.serviceImport.plan(rows([
            { code: '11', parent_code: '10', title_fr: 'Child' },
            { code: '', title_fr: 'Loose' },
            { code: '10', title_fr: 'Folder' },
            { code: '2', title_fr: 'Forfaits' },
        ]));
        await servicesRouter.serviceImport.apply(results);
        expect(order.indexOf(10)).toBeLessThan(order.indexOf(11));
        expect(results[1].code).toBe(77);
        expect(db.Services.update).toHaveBeenCalledWith(expect.objectContaining({ title_fr: 'Forfaits', parent: null }), { where: { serviceCode: 2 } });
    });
});

describe('wrap-up codes import plan', () => {
    it('updates by id or by the same three levels, creates the rest', () => {
        const result = planWrapUps(rows([
            { id: '1', category: 'Account', subcategory: 'Opening', detail: 'Done', active: 'yes' },
            { category: 'account', subcategory: 'OPENING', active: 'non' },
            { category: 'Loan', active: '' },
            { id: '50', category: 'Info' },
        ]));
        expect(result[0]).toMatchObject({ action: 'update', id: 1, values: { N1: 'Account', N2: 'Opening', N3: 'Done' } });
        // Line 3 matches code 1 by its levels, but line 2 already changes code 1
        expect(result[1].error).toMatch(/Code #1 is already changed on line 2/);
        expect(result[2]).toMatchObject({ action: 'create', values: { N1: 'Loan', N2: 'NA', N3: 'NA', isActive: true } });
        expect(result[3]).toMatchObject({ action: 'create', id: 50 });
    });

    it('updates a code found by its levels when nothing else touches it', () => {
        const [r] = planWrapUps(rows([{ category: 'account', subcategory: 'OPENING', active: 'non' }]));
        expect(r).toMatchObject({ action: 'update', id: 1, values: { isActive: false } });
    });

    it('reports errors and duplicates in the file', () => {
        const result = planWrapUps(rows([
            { category: '', subcategory: 'x' },
            { category: 'Loan', detail: 'Done' },
            { category: 'Loan', active: 'maybe' },
            { category: 'Info' },
            { category: 'info' },
        ]));
        expect(result.map(r => r.error)).toEqual([
            expect.stringMatching(/category is required/),
            expect.stringMatching(/detail needs a subcategory/),
            expect.stringMatching(/active must be yes or no/),
            undefined,
            expect.stringMatching(/Same code as line 5/),
        ]);
    });
});

describe('agents import plan', () => {
    const req = { agent: { agentID: 1, role: 'admin' } };

    it('creates and updates agents (name case ignored), parsing lists', () => {
        const [created, updated] = planAgents(rows([
            { name: 'Rasoa', password: 'secret', role: '', services: '1, 2', priority_services: '2', allowed_counters: 'caisse 2, 1' },
            { name: 'hery', password: '', role: 'Admin', services: '', allowed_counters: 'all' },
        ]), req);
        expect(created).toMatchObject({ action: 'create', password: 'secret', values: { agentName: 'Rasoa', role: 'agent', roleId: 2, serviceCodeList: [1, 2], priorityServiceCodeList: [2], allowedCounters: [1, 2] } });
        expect(updated).toMatchObject({ action: 'update', id: 2, password: '', values: { agentName: 'Hery', role: 'admin', roleId: 1, allowedCounters: null } });
    });

    it('reports missing passwords, bad values and duplicates', () => {
        const result = planAgents(rows([
            { name: 'New1' },
            { name: 'New2', password: 'abc' },
            { name: 'New3', password: 'abcd', role: 'boss' },
            { name: 'New4', password: 'abcd', services: '9' },
            { name: 'New5', password: 'abcd', allowed_counters: 'Caisse 9' },
            { name: 'admin', role: 'agent' },
            { name: 'NEW5', password: 'abcd' },
            { password: 'abcd' },
        ]), req);
        expect(result.map(r => r.error)).toEqual([
            expect.stringMatching(/password is required/),
            expect.stringMatching(/at least 4 characters/),
            expect.stringMatching(/role must be agent or admin/),
            expect.stringMatching(/unknown service code "9"/),
            expect.stringMatching(/unknown counter "Caisse 9"/),
            expect.stringMatching(/cannot remove your own admin role/),
            expect.stringMatching(/Same agent as line 6/),
            expect.stringMatching(/name is required/),
        ]);
    });
});

describe('import endpoint', () => {
    it('only plans on a dry run, and saves the valid lines otherwise', async () => {
        const apply = jest.fn();
        const handler = importHandler({ plan: (r) => r.map((x, i) => ({ row: i + 2, action: 'create', label: x.name, error: x.name ? undefined : 'no name' })), apply });
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

        await handler({ body: { rows: [{ name: 'a' }, { name: '' }], dryRun: true } }, res);
        expect(apply).not.toHaveBeenCalled();
        expect(res.json).toHaveBeenLastCalledWith(expect.objectContaining({ dryRun: true, summary: { create: 1, update: 0, error: 1 } }));

        await handler({ body: { rows: [{ name: 'a' }, { name: '' }], dryRun: false } }, res);
        expect(apply).toHaveBeenCalledWith([expect.objectContaining({ label: 'a' })], expect.anything());
    });
});

describe('logo upload check', () => {
    it('accepts PNG, JPEG and plain SVG, refuses the rest', () => {
        expect(detectType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]))).toEqual({ ext: 'png' });
        expect(detectType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toEqual({ ext: 'jpg' });
        expect(detectType(Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>'))).toEqual({ ext: 'svg' });
        expect(detectType(Buffer.from('GIF89a....')).error).toMatch(/Only PNG, JPEG or SVG/);
        expect(detectType(Buffer.from('<html><body>hi</body></html>')).error).toMatch(/Only PNG, JPEG or SVG/);
    });

    it('refuses SVG with scripts, handlers or external content', () => {
        [
            '<svg><script>alert(1)</script></svg>',
            '<svg onload="alert(1)"></svg>',
            '<svg><a href="javascript:alert(1)">x</a></svg>',
            '<svg><foreignObject><div/></foreignObject></svg>',
            '<svg><image href="http://evil/x.png"/></svg>',
        ].forEach(svg => expect(detectType(Buffer.from(svg)).error).toMatch(/scripts or external content/));
        expect(detectType(Buffer.from('<svg><image href="data:image/png;base64,AAAA"/></svg>'))).toEqual({ ext: 'svg' });
    });
});
