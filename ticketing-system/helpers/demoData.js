/*
 * Demo agency for demo mode (helpers/demo.js): a fictional bank branch with 8 services, 10 counters, 2 screens,
 * 12 agents, wrap-up codes, news, and 6 months of ticket history (about 35,000 tickets) up to now.
 *
 * Runs once, on an empty demo database, before seedDatabase (which then only adds what is missing).
 * Rows are inserted in bulk with their real timestamps, so statistics and SLA reports have a history.
 * Numbers are drawn from a seeded generator: the same day gives the same data on each reset.
 *
 * Accounts (password "demo"): admin, and the agents. "demo" (counter 10) is left to the presenter: the
 * live simulator never uses it.
 */
const bcrypt = require('bcryptjs');
const db = require('../models');

const DAYS = 182;
const DEMO_PASSWORD = 'demo';

const SLAS = [
    { slaID: 1, slaName: 'Standard', maxWaitingTime: 15, maxResolvingTimeRegular: 30, maxResolvingTimePriority: 20 },
    { slaID: 2, slaName: 'Premium', maxWaitingTime: 10, maxResolvingTimeRegular: 25, maxResolvingTimePriority: 15 },
    { slaID: 3, slaName: 'VIP', maxWaitingTime: 5, maxResolvingTimeRegular: 15, maxResolvingTimePriority: 10 },
];

// weight = share of visits, minutes = mean service time, codes = wrap-up codes used
const SERVICES = [
    { code: 1, sla: 1, weight: 30, minutes: 5, color: '#2e7d32', codes: [1, 2],
      fr: ['Dépôts et retraits', 'Versements et retraits d\'espèces'], mg: ['Fametrahana sy fanesorana', 'Fametrahana sy fanesorana vola'], en: ['Deposits and withdrawals', 'Cash deposits and withdrawals'] },
    { code: 2, sla: 2, weight: 8, minutes: 18, color: '#1565c0', codes: [3, 4],
      fr: ['Ouverture de compte', 'Ouvrir un compte courant ou épargne'], mg: ['Fanokafana kaonty', 'Hanokatra kaonty vaovao'], en: ['Account opening', 'Open a current or savings account'] },
    { code: 3, sla: 2, weight: 7, minutes: 22, color: '#6a1b9a', codes: [5, 6],
      fr: ['Crédits et prêts', 'Demande et suivi de crédit'], mg: ['Findramam-bola', 'Fangatahana sy fanaraha-maso indram-bola'], en: ['Loans', 'Loan requests and follow-up'] },
    { code: 4, sla: 1, weight: 10, minutes: 9, color: '#ef6c00', codes: [7, 8],
      fr: ['Cartes bancaires', 'Commande, remplacement, code PIN'], mg: ['Karatra banky', 'Fanafarana, fanoloana, kaody PIN'], en: ['Bank cards', 'Order, replacement, PIN code'] },
    { code: 5, sla: 1, weight: 20, minutes: 4, color: '#00838f', codes: [9],
      fr: ['Mobile Money', 'Dépôts et retraits Mobile Money'], mg: ['Mobile Money', 'Fametrahana sy fanesorana Mobile Money'], en: ['Mobile Money', 'Mobile Money deposits and withdrawals'] },
    { code: 6, sla: 1, weight: 9, minutes: 10, color: '#4527a0', codes: [10],
      fr: ['Transferts internationaux', 'Envoyer ou recevoir de l\'argent'], mg: ['Famindram-bola iraisam-pirenena', 'Mandefa na mandray vola'], en: ['International transfers', 'Send or receive money'] },
    { code: 7, sla: 1, weight: 8, minutes: 14, color: '#c62828', codes: [11, 12],
      fr: ['Réclamations', 'Signaler un problème'], mg: ['Fitarainana', 'Hitatitra olana'], en: ['Complaints', 'Report a problem'] },
    { code: 8, sla: 3, weight: 8, minutes: 12, color: '#37474f', codes: [13],
      fr: ['Espace entreprises', 'Clients professionnels'], mg: ['Toerana ho an\'ny orinasa', 'Mpanjifa matihanina'], en: ['Business customers', 'Professional customers'] },
];

const WRAP_UP_CODES = [
    [1, 'Dépôt', 'Espèces', 'Effectué'], [2, 'Retrait', 'Espèces', 'Effectué'],
    [3, 'Compte', 'Ouverture', 'Dossier complet'], [4, 'Compte', 'Ouverture', 'Pièces manquantes'],
    [5, 'Crédit', 'Demande', 'Dossier déposé'], [6, 'Crédit', 'Information', 'Renseignement donné'],
    [7, 'Carte', 'Remplacement', 'Commandée'], [8, 'Carte', 'Code PIN', 'Réinitialisé'],
    [9, 'Mobile Money', 'Opération', 'Effectuée'], [10, 'Transfert', 'International', 'Envoyé'],
    [11, 'Réclamation', 'Traitée', 'Résolue'], [12, 'Réclamation', 'Escaladée', 'Transmise au siège'],
    [13, 'Entreprise', 'Opération', 'Effectuée'],
];

// Counters 1-8 call on screen 1 (main hall), 9-10 on screen 2 (business area)
const COUNTERS = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `Guichet ${i + 1}`, screenID: i < 8 ? '1' : '2' }));

// relief: works at that counter on the regular agent's day off
const AGENTS = [
    { name: 'Rasoa', counter: 1, services: [1, 5], priority: [] },
    { name: 'Hery', counter: 2, services: [1, 5], priority: [] },
    { name: 'Fara', counter: 3, services: [1, 4, 6], priority: [] },
    { name: 'Tiana', counter: 4, services: [1, 5, 6], priority: [6] },
    { name: 'Mamy', counter: 5, services: [2, 3], priority: [3] },
    { name: 'Lova', counter: 6, services: [2, 3, 4], priority: [2] },
    { name: 'Nirina', counter: 7, services: [4, 7], priority: [7] },
    { name: 'Haja', counter: 8, services: [7, 6, 2], priority: [] },
    { name: 'Voahangy', counter: 9, services: [8, 3], priority: [8] },
    { name: 'Andry', counter: 1, services: [1, 5, 4], priority: [], relief: true },
    { name: 'Miora', counter: 5, services: [2, 3, 7], priority: [], relief: true },
    { name: 'demo', counter: 10, services: [1, 2, 3, 4, 5, 6, 7, 8], priority: [8], presenter: true },
];

const NEWS = [
    ['Bienvenue', 'Bienvenue à l\'agence Analakely. Prenez un ticket et patientez, nous vous appelons à l\'écran.', 1],
    ['Horaires', 'Ouvert du lundi au vendredi de 8 h à 17 h, le samedi de 8 h à 12 h.', 2],
    ['Mobile Money', 'Vos dépôts Mobile Money sans frais jusqu\'à la fin du mois.', 3],
    ['Sécurité', 'Ne communiquez jamais votre code PIN, même à un agent de la banque.', 4],
];

// Arrivals per opening hour (8 h, 9 h ... 16 h), relative
const HOURLY = [0.7, 1.3, 1.5, 1.2, 0.8, 0.9, 1.3, 1.2, 0.6];

/** Seeded random numbers (mulberry32). */
function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Rows with their timestamps, in batches (bypasses the model hooks: the memory store loads after). */
async function insert(Model, rows, now) {
    if (rows.length === 0) return;
    const table = Model.getTableName();
    const stamped = Model.options.timestamps === false ? rows
        : rows.map(r => ({ createdAt: now, updatedAt: now, ...r }));
    for (let i = 0; i < stamped.length; i += 1000) {
        await db.sequelize.getQueryInterface().bulkInsert(table, stamped.slice(i, i + 1000));
    }
}

/** True on a database that has never been used (no service and no ticket). */
async function isEmpty() {
    return (await db.Services.count()) === 0 && (await db.Ticket.count()) === 0;
}

async function generate() {
    const started = Date.now();
    const now = new Date();
    const random = rng(Number(now.toISOString().slice(0, 10).replace(/-/g, '')));
    const between = (min, max) => min + random() * (max - min);
    const pick = (list) => list[Math.floor(random() * list.length)];
    const weighted = (items, weightOf) => {
        let r = random() * items.reduce((sum, it) => sum + weightOf(it), 0);
        for (const it of items) { r -= weightOf(it); if (r <= 0) return it; }
        return items[items.length - 1];
    };
    // Service time: log-normal around the mean
    const serviceMinutes = (mean) => {
        const u = Math.max(random(), 1e-9), v = random();
        const normal = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
        return Math.max(1, mean * Math.exp(0.45 * normal - 0.1));
    };

    // ---------- Reference data ----------
    await insert(db.Role, [
        { roleID: 1, name: 'admin', description: 'Administrator' },
        { roleID: 2, name: 'agent', description: 'Agent' },
    ], now);
    await insert(db.StatusCode, [[-1, 'DRAFT'], [0, 'NEW'], [1, 'ASSIGNED'], [2, 'HOLD'], [3, 'TRANSFERRED'], [4, 'CLOSED'], [5, 'CANCELLED']]
        .map(([id, description]) => ({ id, description })), now);
    await insert(db.SLA, SLAS, now);
    await insert(db.Services, SERVICES.map(s => ({
        serviceCode: s.code, description: s.fr[0],
        title_fr: s.fr[0], description_fr: s.fr[1], title_mg: s.mg[0], description_mg: s.mg[1], title_en: s.en[0], description_en: s.en[1],
        parent: null, hasChild: 'no', slaID: s.sla, pictureColor: s.color, displayType: 'list',
    })), now);
    await insert(db.Counter, COUNTERS.map(c => ({ ...c, isActive: true })), now);
    await insert(db.WrapUpCode, WRAP_UP_CODES.map(([id, N1, N2, N3]) => ({ id, N1, N2, N3, isActive: true })), now);

    const hash = await bcrypt.hash(DEMO_PASSWORD, await bcrypt.genSalt(10));
    const agentRows = [{ agentID: 1, agentName: 'admin', counterID: null, agentCounter: 'none', password: hash,
        serviceCodeList: '[]', priorityServiceCodeList: '[]', allowedCounters: null, treatPriorityAsRegular: 'no', screenID: 0, role: 'admin', roleId: 1 }];
    AGENTS.forEach((a, i) => {
        a.id = i + 2;
        const counter = COUNTERS[a.counter - 1];
        agentRows.push({ agentID: a.id, agentName: a.name, counterID: counter.id, agentCounter: counter.name, password: hash,
            serviceCodeList: JSON.stringify(a.services), priorityServiceCodeList: JSON.stringify(a.priority),
            allowedCounters: JSON.stringify(a.relief ? [counter.id, 2, 6] : [counter.id]), treatPriorityAsRegular: 'no',
            screenID: Number(counter.screenID), role: 'agent', roleId: 2 });
    });
    await insert(db.Agent, agentRows, now);

    await insert(db.SitePreference, [
        { key: 'company', value: 'Banque Démo' },
        { key: 'location', value: 'Agence Analakely' },
        { key: 'display_screens', value: JSON.stringify([{ id: 1, name: 'Hall principal' }, { id: 2, name: 'Espace entreprises' }]) },
        { key: 'setup_completed_at', value: now.toISOString() },
        { key: 'demo_generated_at', value: now.toISOString() },
    ], now);
    await insert(db.BreakingNews, NEWS.map(([title, content, order]) => ({
        title, content, language: 'fr', displayDurationSec: 8, enabled: true, order,
    })), now);

    // ---------- Ticket history ----------
    const tickets = [], history = [], wrapUps = [];
    let ticketId = 0;
    const regulars = AGENTS.filter(a => !a.relief && !a.presenter);
    const day0 = new Date(now); day0.setHours(0, 0, 0, 0);

    for (let d = DAYS; d >= 0; d--) {
        const day = new Date(day0); day.setDate(day.getDate() - d);
        const weekday = day.getDay(); // 0 Sunday
        if (weekday === 0) continue;
        const saturday = weekday === 6;
        const hours = saturday ? 4 : 9;

        // Who works today: each regular agent is off about one weekday in six, replaced by a relief agent
        const onDuty = [];
        for (const a of regulars) {
            if (!saturday && random() < 0.16) {
                const relief = AGENTS.find(r => r.relief && r.counter === a.counter) || AGENTS.find(r => r.relief && !onDuty.includes(r));
                if (relief && !onDuty.includes(relief)) onDuty.push({ ...relief, counter: a.counter });
                continue;
            }
            if (saturday && random() < 0.4) continue; // smaller Saturday team
            onDuty.push(a);
        }
        if (onDuty.length === 0) continue;
        const free = new Map(onDuty.map(a => [a, day.getTime() + 8 * 3600e3]));

        // Volume: weekday pattern, slow growth over the period, busier end of month
        const factor = (saturday ? 0.45 : [0, 1.15, 1, 0.95, 1, 1.1][weekday])
            * (1 + 0.12 * (DAYS - d) / DAYS) * (day.getDate() >= 25 ? 1.15 : 1) * between(0.85, 1.15);
        const count = Math.round(215 * factor);

        const arrivals = [];
        for (let i = 0; i < count; i++) {
            const h = weighted([...HOURLY.keys()].slice(0, hours), k => HOURLY[k]);
            const lastHour = saturday ? 45 : 60; // last tickets at 11:45 on Saturday
            const minute = between(0, h === hours - 1 ? lastHour - 15 : 60);
            arrivals.push(day.getTime() + (8 + h) * 3600e3 + minute * 60e3);
        }
        arrivals.sort((a, b) => a - b);

        let number = 0;
        for (const arrival of arrivals) {
            if (arrival > now.getTime()) break;
            const service = weighted(SERVICES, s => s.weight);
            const id = ++ticketId;
            number++;
            const t = {
                id, number, label: String(number), serviceID: service.code, statusID: 0, agentID: null, counterName: null, showingLabel: 0,
                assignedAt: null, holdStartedAt: null, holdSeconds: 0, showTime: null, screenId: null,
                isPriority: random() < 0.07, tokenID: null, createdAt: new Date(arrival), updatedAt: new Date(arrival),
            };
            tickets.push(t);
            history.push({ ticketID: id, statusID: 0, agentID: null, newServiceID: service.code, message: 'CREATE', createdAt: t.createdAt, updatedAt: t.createdAt });

            // The agent on duty for this service who is free first
            const candidates = onDuty.filter(a => a.services.includes(service.code));
            const agent = candidates.length ? candidates.reduce((best, a) => (free.get(a) < free.get(best) ? a : best)) : null;
            const start = agent ? Math.max(arrival + between(20, 90) * 1e3, free.get(agent) + between(15, 120) * 1e3) : Infinity;

            if (start - arrival > 55 * 60e3) {
                // Nobody could take it, or the wait was too long: the customer left, the ticket is cancelled
                const left = arrival + between(30, 55) * 60e3;
                if (left <= now.getTime()) {
                    t.statusID = 5; t.updatedAt = new Date(left);
                    history.push({ ticketID: id, statusID: 5, agentID: null, newServiceID: service.code, message: 'STATUS UPDATE', createdAt: t.updatedAt, updatedAt: t.updatedAt });
                }
                continue;
            }
            if (start > now.getTime()) continue; // still waiting

            const counter = COUNTERS[agent.counter - 1];
            const noShow = random() < 0.04;
            const hold = !noShow && random() < 0.06 ? Math.round(between(60, 480)) : 0;
            const end = noShow ? start + between(90, 180) * 1e3 : start + serviceMinutes(service.minutes) * 60e3 + hold * 1e3;
            free.set(agent, end);
            Object.assign(t, {
                statusID: 1, agentID: agent.id, counterName: counter.name, showingLabel: 2, assignedAt: new Date(start),
                showTime: new Date(start), screenId: counter.screenID, updatedAt: new Date(start),
            });
            history.push({ ticketID: id, statusID: 1, agentID: agent.id, newServiceID: service.code, message: 'ASSIGN', createdAt: t.assignedAt, updatedAt: t.assignedAt });
            const shown = new Date(start + 20e3);
            history.push({ ticketID: id, statusID: 1, agentID: agent.id, newServiceID: service.code, message: 'SHOWED', createdAt: shown, updatedAt: shown });
            if (end > now.getTime()) continue; // being served now: the live simulator finishes it

            if (noShow) {
                const recall = new Date(start + 60e3);
                history.push({ ticketID: id, statusID: 1, agentID: agent.id, newServiceID: service.code, message: 'SCREEN CALL', createdAt: recall, updatedAt: recall });
            }
            t.statusID = noShow ? 5 : 4;
            t.holdSeconds = hold;
            t.updatedAt = new Date(end);
            history.push({ ticketID: id, statusID: t.statusID, agentID: agent.id, newServiceID: service.code, message: 'STATUS UPDATE', createdAt: t.updatedAt, updatedAt: t.updatedAt });
            if (!noShow) {
                const codes = random() < 0.75 ? [pick(service.codes)] : [...new Set([pick(service.codes), pick(service.codes)])];
                for (const wrapUpCodeID of codes) wrapUps.push({ ticketID: id, wrapUpCodeID, createdAt: t.updatedAt });
            }
        }
    }

    await insert(db.Ticket, tickets, now);
    await insert(db.TicketHistory, history, now);
    await insert(db.TicketWrapUpCode, wrapUps, now);
    console.log(`[demo] Demo data generated: ${tickets.length} tickets, ${history.length} history rows, ` +
        `${wrapUps.length} wrap-up codes in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}

module.exports = { isEmpty, generate, DEMO_PASSWORD, AGENTS };
