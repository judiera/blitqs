const db = require('../models');
const store = require('../helpers/memoryStore');
const templates = require('../helpers/serviceTemplates');

beforeEach(() => {
    store.services.seed([
        { serviceCode: 1, title_fr: 'Caisse', title_en: 'Cash desk', description: 'Caisse', parent: null, hasChild: 'yes', pictureColor: '#16a34a', displayType: 'list', prefix: 'A', picturePath: 'icon:cash', slaID: 3 },
        { serviceCode: 2, title_fr: 'Dépôt', description: 'Dépôt', parent: 1, hasChild: 'no', pictureColor: '#4caf50', displayType: 'list' },
    ]);
    store.slas.seed([{ slaID: 3, slaName: 'Standard', maxWaitingTime: 10, maxResolvingTimeRegular: 10, maxResolvingTimePriority: 5 }]);
    store.agents.seed([
        { agentID: 2, agentName: 'Hery', password: 'x', role: 'agent', roleId: 2, agentCounter: 'none', serviceCodeList: [2], priorityServiceCodeList: [] },
    ]);
    store.preferences.seed([]);
    store.tickets.seed([]);
});
afterEach(() => jest.restoreAllMocks());

describe('built-in templates', () => {
    it('loads one valid template per company type', () => {
        const builtIns = templates.all().filter(t => t.builtIn);
        expect(builtIns.map(t => t.companyType)).toEqual(['telecom', 'hospital', 'bank', 'public', 'airport', 'lab', 'other']);
        expect(new Set(builtIns.map(t => t.id)).size).toBe(builtIns.length);
        for (const t of builtIns) {
            expect(templates.countNodes(t.services)).toBeGreaterThan(3);
            const walk = (nodes) => nodes.forEach(n => {
                expect(n.title.fr && n.title.mg && n.title.en).toBeTruthy();
                if (n.children) walk(n.children);
            });
            walk(t.services);
        }
    });

    it('cannot be changed or deleted', async () => {
        await expect(templates.save({ name: 'x', services: [{ title: 'A' }] }, { id: 'bank' })).rejects.toMatchObject({ status: 403 });
        await expect(templates.remove('bank')).rejects.toMatchObject({ status: 403 });
    });
});

describe('template validation', () => {
    const svc = (extra) => ({ name: 'T', services: [{ title: { fr: 'A' }, ...extra }] });

    it('normalises a template (defaults dropped, unknown type -> other)', () => {
        const t = templates.cleanTemplate({ name: '  Mine ', companyType: 'zoo', services: [{ title: 'Accueil', color: '#4CAF50', display: 'LIST', prefix: 'ab', children: [] }] });
        expect(t).toEqual({ name: 'Mine', companyType: 'other', description: '', services: [{ title: { fr: 'Accueil', mg: 'Accueil', en: 'Accueil' }, prefix: 'AB' }] });
    });

    it('names the service in error', () => {
        expect(() => templates.cleanTemplate({ services: [{ title: 'A' }] })).toThrow(/name/);
        expect(() => templates.cleanTemplate({ name: 'T', services: [] })).toThrow(/no service/);
        expect(() => templates.cleanTemplate({ name: 'T', services: [{ title: 'A', children: [{}] }] })).toThrow(/Service 1.1: a title is required/);
        expect(() => templates.cleanTemplate(svc({ color: 'red' }))).toThrow(/"A": invalid color/);
        expect(() => templates.cleanTemplate(svc({ picture: 'C:\\x.png' }))).toThrow(/invalid picture/);
        expect(() => templates.cleanTemplate(svc({ prefix: 'A1' }))).toThrow(/"A"/);
        expect(() => templates.cleanTemplate(svc({ display: 'table' }))).toThrow(/display/);
        expect(() => templates.cleanTemplate({ format: 'other', name: 'T', services: [{ title: 'A' }] })).toThrow(/Not a service template file/);
    });
});

describe('current services as a template', () => {
    it('keeps the tree, pictures, prefixes and SLA names', () => {
        const tree = templates.currentServices();
        expect(tree).toHaveLength(1);
        expect(tree[0]).toMatchObject({ title: { fr: 'Caisse', en: 'Cash desk' }, prefix: 'A', picture: 'icon:cash', color: '#16a34a', sla: 'Standard' });
        expect(tree[0].children.map(c => c.title.fr)).toEqual(['Dépôt']);
        const clean = templates.cleanTemplate({ name: 'Snapshot', services: tree });
        expect(clean.services[0].children[0]).toEqual({ title: { fr: 'Dépôt' } }); // automatic color dropped
    });
});

describe('applying a template', () => {
    const t = templates.cleanTemplate({
        name: 'Bank', services: [
            { title: { fr: 'caisse ', en: 'Till' }, children: [{ title: { fr: 'Dépôt' } }, { title: { fr: 'Retrait' } }] },
            { title: { en: 'Loans' }, sla: 'standard', children: [{ title: { en: 'New loan' } }] },
        ],
    });

    it('add: reuses services with the same title under the same parent', async () => {
        const r = await templates.preview(t, { mode: 'add' });
        expect(r).toMatchObject({ mode: 'add', create: 3, reuse: 2, remove: 0, blocked: null });
        expect((await templates.preview(t, { mode: 'add', skip: ['1', '0.1'] })).create).toBe(0);
    });

    it('replace: counts what goes and is refused while tickets are open', async () => {
        expect(await templates.preview(t, { mode: 'replace' })).toMatchObject({ create: 5, reuse: 0, remove: 2, agents: 1, blocked: null });
        store.tickets.seed([{ id: 1, ticketNumber: 1, serviceID: 2, statusID: 0, createdAt: new Date(), updatedAt: new Date() }]);
        const r = await templates.preview(t, { mode: 'replace' });
        expect(r.blocked).toMatch(/1 ticket/);
        await expect(templates.apply(t, { mode: 'replace' })).rejects.toMatchObject({ status: 409 });
    });

    it('add: creates the missing services under the right parents', async () => {
        let next = 100;
        const create = jest.spyOn(db.Services, 'create').mockImplementation(async (v) => ({ serviceCode: ++next, ...v }));
        jest.spyOn(db.Services, 'update').mockResolvedValue([1]);
        await templates.apply(t, { mode: 'add' });
        expect(create.mock.calls.map(([v]) => [v.title_fr || v.title_en, v.parent, v.slaID])).toEqual([
            ['Retrait', 1, null],
            ['Loans', null, 3],
            ['New loan', 102, null],
        ]);
    });

    it('rejects an unknown mode', async () => {
        await expect(templates.preview(t, { mode: 'merge' })).rejects.toMatchObject({ status: 400 });
    });
});

describe('service delete helpers', () => {
    const tree = require('../helpers/serviceTree');

    it('counts open tickets per service', () => {
        const now = new Date();
        store.tickets.seed([
            { id: 1, ticketNumber: 1, serviceID: 2, statusID: 0, createdAt: now, updatedAt: now },
            { id: 2, ticketNumber: 2, serviceID: 2, statusID: 4, createdAt: now, updatedAt: now },
            { id: 3, ticketNumber: 3, serviceID: 1, statusID: 2, createdAt: now, updatedAt: now },
        ]);
        expect(tree.openTicketCount([2])).toBe(1);
        expect(tree.openTicketCount([5])).toBe(0);
        expect(tree.openTicketCount()).toBe(2);
    });

    it('removes deleted services from agents lists only where present', async () => {
        store.agents.seed([
            { agentID: 2, agentName: 'Hery', password: 'x', role: 'agent', roleId: 2, agentCounter: 'none', serviceCodeList: [2, 7], priorityServiceCodeList: [2] },
            { agentID: 3, agentName: 'Soa', password: 'x', role: 'agent', roleId: 2, agentCounter: 'none', serviceCodeList: [7], priorityServiceCodeList: [] },
        ]);
        const saved = [];
        jest.spyOn(db.Agent, 'findByPk').mockImplementation(async (id) => ({
            agentID: id,
            save: async function save() { saved.push([id, this.serviceCodeList, this.priorityServiceCodeList]); },
        }));
        await tree.removeFromAgents([2]);
        expect(saved).toEqual([[2, [7], []]]);
    });
});
