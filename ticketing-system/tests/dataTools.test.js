const AdmZip = require('adm-zip');
const ExcelJS = require('exceljs');
const store = require('../helpers/memoryStore');
const numbering = require('../helpers/numbering');
const { cleanFilters } = require('../helpers/dataTools/datasets');
const files = require('../helpers/dataTools/files');
const { readArchive } = require('../helpers/dataTools/archive');

const SLAS = [{ slaID: 1, slaName: 'Standard', maxWaitingTime: 15, maxResolvingTimeRegular: 30, maxResolvingTimePriority: 20 }];
const SERVICES = [
    { serviceCode: 1, title_fr: 'Caisse', title_en: 'Cash', parent: null, hasChild: 'yes', prefix: 'A', slaID: 1 },
    { serviceCode: 2, title_fr: 'Retrait', title_en: 'Withdrawal', parent: 1, hasChild: 'no', prefix: null, slaID: 1 },
    { serviceCode: 3, title_fr: 'Conseil', title_en: 'Advice', parent: null, hasChild: 'no', prefix: 'B', slaID: null },
];

beforeEach(() => {
    store.slas.seed(SLAS);
    store.services.seed(SERVICES);
    store.agents.seed([]);
    store.counters.seed([]);
    store.preferences.seed([]);
});

describe('data filters', () => {
    it('defaults to the last 30 days and checks dates', () => {
        const f = cleanFilters({});
        expect(f.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(f.toDate.getHours()).toBe(23);
        expect(cleanFilters({ from: '2026-12-10', to: '2026-12-01' }).error).toMatch(/after/);
        expect(cleanFilters({ from: '10/12/2026' }).error).toMatch(/YYYY-MM-DD/);
        expect(cleanFilters({ statuses: [1, 99, '4'], priority: 'maybe' })).toMatchObject({ statuses: [1, 4], priority: 'all' });
    });

});

describe('files', () => {
    const table = {
        name: 'Test',
        columns: [
            { key: 'name', label: 'Name', type: 'string' },
            { key: 'wait', label: 'Wait', type: 'minutes' },
            { key: 'ok', label: 'OK', type: 'bool' },
            { key: 'pct', label: 'SLA', type: 'percent' },
            { key: 'at', label: 'At', type: 'datetime' },
        ],
        rows: [
            { name: 'Ravo; "Jean"', wait: 3.25, ok: true, pct: 87.5, at: new Date(2026, 11, 9, 8, 5, 0) },
            { name: '=CMD()', wait: null, ok: false, pct: null, at: null },
        ],
        totals: { name: 'Total', wait: 3.3, ok: null, pct: 87.5, at: null },
    };

    it('writes CSV the way Excel expects (BOM, ;, quoting, no formulas)', () => {
        const csv = files.toCsv(table);
        expect(csv.charCodeAt(0)).toBe(0xfeff);
        const lines = csv.slice(1).split('\r\n');
        expect(lines[0]).toBe('Name;Wait;OK;SLA (%);At');
        expect(lines[1]).toBe('"Ravo; ""Jean""";3.3;yes;87.5;2026-12-09 08:05:00');
        expect(lines[2]).toBe("'=CMD();;no;;");
        expect(lines[3]).toBe('Total;3.3;;87.5;');
    });

    it('writes Excel with typed cells and local times', async () => {
        const buffer = await files.toXlsx([table], { info: [['Report', 'Test']] });
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buffer);
        expect(wb.worksheets.map(w => w.name)).toEqual(['Report', 'Test']);
        const ws = wb.getWorksheet('Test');
        expect(ws.getRow(1).values.slice(1)).toEqual(['Name', 'Wait', 'OK', 'SLA (%)', 'At']);
        expect(ws.getRow(2).getCell(2).value).toBe(3.25);
        expect(ws.getRow(2).getCell(3).value).toBe('yes');
        const at = ws.getRow(2).getCell(5).value; // stored without time zone: reads back as 08:05 UTC
        expect([at.getUTCHours(), at.getUTCMinutes()]).toEqual([8, 5]);
        expect(ws.getRow(4).getCell(1).value).toBe('Total');
    });

    it('makes safe file names', () => {
        expect(files.fileName('Détail décembre / agents', 'xlsx')).toMatch(/^Detail_decembre_agents_\d{4}-\d{2}-\d{2}\.xlsx$/);
        expect(files.fileName('../../x', 'csv')).toMatch(/^x_/);
    });
});

describe('configuration archives', () => {
    const zipWith = (entries) => {
        const z = new AdmZip();
        Object.entries(entries).forEach(([name, value]) => z.addFile(name, Buffer.from(typeof value === 'string' ? value : JSON.stringify(value))));
        return z.toBuffer();
    };
    const manifest = { app: 'BlitQS', format: 1, kind: 'config' };

    it('refuses files that are not BlitQS archives', () => {
        expect(() => readArchive(Buffer.from('hello'))).toThrow(/not a ZIP/);
        expect(() => readArchive(zipWith({ 'a.txt': 'x' }))).toThrow(/manifest/);
        expect(() => readArchive(zipWith({ 'manifest.json': { app: 'Other' } }))).toThrow(/not a BlitQS/);
        expect(() => readArchive(zipWith({ 'manifest.json': { ...manifest, format: 99 } }))).toThrow(/newer version/);
        expect(() => readArchive(zipWith({ 'manifest.json': manifest }))).toThrow(/no table/);
    });

    it('refuses an archive without an administrator', () => {
        const buf = zipWith({ 'manifest.json': manifest, 'tables/Agent.json': [{ agentID: 2, agentName: 'a', role: 'agent', roleId: 2 }] });
        expect(() => readArchive(buf)).toThrow(/administrator/);
        const ok = zipWith({ 'manifest.json': manifest, 'tables/Agent.json': [{ agentID: 1, agentName: 'admin', role: 'admin', roleId: 1 }] });
        expect(Object.keys(readArchive(ok).tables)).toEqual(['Agent']);
    });
});

describe('numbering after a reset', () => {
    it('numbering restarts after a reset made today, not one made before', () => {
        const today = store.startOfToday();
        store.preferences.seed([]);
        expect(numbering.numberingStart()).toEqual(today);
        const resetAt = new Date(today.getTime() + 3600 * 1000);
        store.preferences.seed([{ key: 'numbering_reset_at', value: resetAt.toISOString() }]);
        expect(numbering.numberingStart()).toEqual(resetAt);
        store.preferences.seed([{ key: 'numbering_reset_at', value: new Date(today.getTime() - 3600 * 1000).toISOString() }]);
        expect(numbering.numberingStart()).toEqual(today);
    });
});
