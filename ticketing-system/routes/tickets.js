/**
 * Ticket Routes API Documentation
 * --------------------------------
 * 
 * POST   /tickets
 *   - Create a new ticket.
 *   - Body: { serviceID }
 *   - Returns: created ticket object
 * 
 * GET    /tickets/list
 *   - List tickets with optional filters and pagination.
 *   - Query: startDate, endDate, agentID, serviceID, statusID, page, limit
 *   - Returns: { tickets: [...], pagination: {...} }
 * 
 * GET    /tickets/breached/waiting
 *   - Get the oldest ticket that has breached waiting SLA.
 *   - Returns: { ticket, sla: {...} }
 * 
 * GET    /tickets/:id/sla
 *   - Get a single ticket with SLA details.
 *   - Returns: { ticket, sla: {...} }
 * 
 * PUT    /tickets/:id/assign
 *   - Manually assign a ticket to an agent/counter/status.
 *   - Body: { newStatusCode, newCounterName, newAgentId, agentID, counterName, statusID }
 *   - Returns: updated ticket
 * 
 * PUT    /tickets/:id
 *   - (Protected) Update ticket fields (serviceID); notes are saved as a comment.
 *   - Body: { serviceID, notes }
 *   - Returns: updated ticket
 *
 * GET    /tickets/:id/details
 *   - (Protected) Everything about one ticket: service, agents, transfers, times per status,
 *     SLA, history, wrap-up codes, comments.
 *
 * POST   /tickets/:id/comments
 *   - (Protected) Add a comment, written by the logged-in agent.
 *   - Body: { text }
 *   - Returns: created comment
 * 
 * POST   /tickets/ticketForMe
 *   - (Protected) Agent requests next ticket (queue logic).
 *   - Body: { agentID, treatPriorityAsRegular }
 *   - Returns: { ticket, breachSuggestion }
 * 
 * POST   /tickets/takeBreach/:ticketID
 *   - (Protected) Agent takes a breached ticket by ID.
 *   - Returns: { ticket, message }
 * 
 * PUT    /tickets/changeStatus
 *   - (Protected) Change ticket status.
 *   - Body: { ticketID, newStatusID }
 *   - Returns: updated ticket
 * 
 * PUT    /tickets/requeue
 *   - (Protected) Requeue a ticket (set to NEW, unassign agent).
 *   - Body: { ticketID }
 *   - Returns: updated ticket
 * 
 * PUT    /tickets/call
 *   - (Protected) Call or recall a ticket to a screen.
 *   - Body: { ticketID, screenId? }  screenId omitted: the screens of the agent's counter
 *   - Returns: updated ticket
 * 
 * PUT    /tickets/showed
 *   - Mark a ticket as shown on screen (public).
 *   - Body: { ticketID }
 *   - Returns: updated ticket
 * 
 * GET    /tickets/ticketCounts/:agentID
 *   - (Protected) Get ticket counts for an agent (open, closed, etc).
 *   - Returns: { openTicketsCount, regularQueueCount, ... }
 * 
 * GET    /tickets/counterForecast
 *   - (Protected) Get forecast of next/current ticket per counter/agent.
 *   - Returns: { counters: [...] }
 * 
 * GET    /tickets/counterForecastPublic
 *   - (Public) Same as above, no auth required.
 *   - Returns: { counters: [...] }
 * 
 * GET    /tickets/dailyStats
 *   - Get today's ticket stats (total, open, closed).
 *   - Returns: { totalTickets, openTickets, closedTickets, date }
 * 
 * GET    /tickets/stats
 *   - Get overall ticket stats (total, open, closed, avg resolution time).
 *   - Returns: { totalTickets, openTickets, closedTickets, averageResolutionTime }
 * 
 * GET    /tickets/serviceAnalytics
 *   - Get analytics: top demanded and time-consuming services.
 *   - Returns: { topDemanded: [...], topTimeConsuming: [...] }
 * 
 * GET    /tickets/queue/:agentID
 *   - (Protected) Get all NEW tickets in queue, categorized for agent.
 *   - Returns: { tickets: [...], agentServiceCodes: { priority, regular } }
 * 
 */

const express = require('express');
const router = express.Router();
const db = require('../models');
const Ticket = db.Ticket;
const Agent = db.Agent;
const logHistory = require('../helpers/logHistory');
const { buildCounterForecast } = require('../helpers/counterForecast');
const { calculateTicketSLASync, getSLAStatusColor, getSLAStatusText } = require('../helpers/slaHelper');
const store = require('../helpers/memoryStore');
const { screenList, screensForAgent } = require('../helpers/screens');
const { buildTicketDetails } = require('../helpers/ticketDetails');
const tokens = require('../helpers/tokens');
const numbering = require('../helpers/numbering');
const { Op } = require('sequelize');
const { Sequelize } = require('sequelize'); // Import Sequelize
const moment = require('moment'); // Import moment
const authRouter = require('./auth'); // import router to access attached auth middleware
const auth = authRouter.auth; // auth middleware

// Définition des statuts de ticket
const modules = require('../helpers/modules'); // optional modules (Pro): SMS, agent presence
const transfer = require('../helpers/transfer'); // transfers to an agent / a service, return to the agent

const TICKET_STATUS = {
    DRAFT: -1,
    NEW: 0,
    ASSIGNED: 1,
    HOLD: 2,
    TRANSFERRED: 3,
    CLOSED: 4,
    CANCELLED: 5
};

// Reads come from the in-memory store (helpers/memoryStore.js); only writes reach MySQL.

const sameNum = (a, b) => a !== null && a !== undefined && Number(a) === Number(b);
const createdSince = (since) => (t) => new Date(t.createdAt) >= since;

/** SLA info + UI color/text for a ticket. */
const withSLA = (ticket) => {
    const slaInfo = calculateTicketSLASync(ticket);
    return { ...slaInfo, color: getSLAStatusColor(slaInfo), statusText: getSLAStatusText(slaInfo) };
};

// Fonctions utilitaires internes
async function findAgent(agentID) {
    const agent = store.agents.get(agentID);
    if (!agent) {
        const error = new Error('Agent not found');
        error.name = 'AgentNotFoundError';
        throw error;
    }
    // A module may add services (Pro presence: services covered for an absent colleague)
    return modules.agentView(agent);
}

async function getAssignedTicket(agentID) {
    const [ticket] = store.tickets.filter(t => t.statusID === TICKET_STATUS.ASSIGNED && sameNum(t.agentID, agentID));
    return ticket ? store.tickets.instance(ticket.id) : null;
}

/** Oldest NEW ticket whose service is in `serviceIDs`, as a writable instance (or null). */
async function oldestNewTicket(serviceIDs) {
    const wanted = new Set((serviceIDs || []).map(Number));
    const [ticket] = transfer.urgentFirst(store.tickets.filter(t => t.statusID === TICKET_STATUS.NEW && wanted.has(Number(t.serviceID))));
    return ticket ? store.tickets.instance(ticket.id) : null;
}

function findBreachedWaitingTicket() {
    // Find oldest ticket with NEW status that has breached waiting SLA (first 100 checked)
    const tickets = store.tickets.filter(t => t.statusID === TICKET_STATUS.NEW).slice(0, 100);
    for (const ticket of tickets) {
        const slaInfo = calculateTicketSLASync(ticket);
        if (slaInfo.hasSLA && slaInfo.isWaitingSLABreached) {
            return ticket;
        }
    }
    return null;
}

/** screens: where the call is shown, "1,3" (null = all screens), normally those of the agent's counter. */
async function assignTicket(ticket, agentID, counterName, screens) {
    const wasWaiting = Number(ticket.statusID) === TICKET_STATUS.NEW;
    ticket.statusID = TICKET_STATUS.ASSIGNED;
    ticket.urgent = false;
    ticket.agentID = agentID;
    // SLA: waiting ends, resolving starts (a transferred ticket keeps its first taking)
    if (wasWaiting || !ticket.assignedAt) ticket.assignedAt = new Date();
    ticket.showingLabel = 1;
    ticket.showTime = new Date(); // Record when shown on screen
    ticket.counterName = counterName;
    ticket.screenId = screenList(screens) ?? null;
    await ticket.save();
    await logHistory(ticket.id, ticket.statusID, ticket.agentID, ticket.serviceID, "ASSIGN");
    return ticket;
}

async function updateTicketStatus(ticketID, newStatusID) {
    const ticket = await store.tickets.instance(ticketID);
    if (!ticket) {
        throw new Error('Ticket not found');
    }
    ticket.statusID = newStatusID;
    await ticket.save();
    await logHistory(ticket.id, ticket.statusID, ticket.agentID, ticket.serviceID, "STATUS UPDATE");
    return ticket;
}

async function requeueTicket(ticketID) {
    const ticket = await store.tickets.instance(ticketID);
    if (!ticket) {
        throw new Error('Ticket not found');
    }
    ticket.statusID = TICKET_STATUS.NEW;
    ticket.agentID = null;
    ticket.assignedAt = null;
    ticket.showingLabel = 0;
    ticket.screenId = null;
    ticket.urgent = false;
    await ticket.save();
    await logHistory(ticket.id, ticket.statusID, ticket.agentID, ticket.serviceID, "REQUEUE");
    return ticket;
}

/** Show (again) on screen. screens: given ("1,3", [1,3]; null/0 = all), else the screens of the agent's counter. */
async function callOrRecallTicket(ticketID, screens) {
    const ticket = await store.tickets.instance(ticketID);
    if (!ticket) {
        throw new Error('Ticket not found');
    }
    ticket.showingLabel = 1;
    ticket.showTime = new Date(); // Record when shown on screen
    ticket.screenId = screens !== undefined
        ? screenList(screens) ?? null
        : screensForAgent(ticket.agentID ? store.agents.get(ticket.agentID) : null);
    await ticket.save();
    await logHistory(ticket.id, ticket.statusID, ticket.agentID, ticket.serviceID, "SCREEN CALL");
    return ticket;
}

async function showed(ticketID) {
    const ticket = await store.tickets.instance(ticketID);
    if (!ticket) {
        throw new Error('Ticket not found');
    }
    ticket.showingLabel = 2;
    await ticket.save();
    await logHistory(ticket.id, ticket.statusID, ticket.agentID, ticket.serviceID, "SHOWED");
    return ticket;
}

async function getTicketCounts(agentID) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const agent = await findAgent(agentID);

    const isToday = createdSince(today);
    const counted = store.tickets.filter(t => isToday(t) && (
        t.statusID === TICKET_STATUS.NEW ||
        (sameNum(t.agentID, agentID) && [TICKET_STATUS.CLOSED, TICKET_STATUS.HOLD, TICKET_STATUS.CANCELLED].includes(t.statusID))
    ));
    const countMap = {};
    counted.forEach(t => { countMap[t.statusID] = (countMap[t.statusID] || 0) + 1; });

    // NEW tickets of today, split into the agent's regular and priority queues
    const newTickets = counted.filter(t => t.statusID === TICKET_STATUS.NEW);
    const regularQueueCount = newTickets.filter(t =>
        agent.serviceCodeList.includes(t.serviceID)
    ).length;

    const priorityQueueCount = newTickets.filter(t =>
        agent.priorityServiceCodeList.includes(t.serviceID)
    ).length;

    // Tickets this agent can take (a service in both lists counts once)
    const myQueueCount = newTickets.filter(t =>
        agent.serviceCodeList.includes(t.serviceID) || agent.priorityServiceCodeList.includes(t.serviceID)
    ).length;

    return {
        openTicketsCount: countMap[TICKET_STATUS.NEW] || 0,
        regularQueueCount,
        priorityQueueCount,
        myQueueCount,
        closedTicketsCount: countMap[TICKET_STATUS.CLOSED] || 0,
        holdTicketsCount: countMap[TICKET_STATUS.HOLD] || 0,
        revokedTicketsCount: countMap[TICKET_STATUS.CANCELLED] || 0
    };
}

async function assignNextTicketToAgent(agentID, treatPriorityAsRegular) {
    const agent = await findAgent(agentID);
    // Require counter assignment for the agent
    const hasCounter = (agent.counterID !== null && agent.counterID !== undefined) || (agent.agentCounter && agent.agentCounter.toLowerCase() !== 'none');
    if (!hasCounter) {
        const error = new Error('Agent has no counter assigned');
        error.name = 'NoCounterAssignedError';
        throw error;
    }
    // Vérifie si l'agent a déjà un ticket assigné
    let assignedTicket = await getAssignedTicket(agentID);
    if (assignedTicket) {
        return assignedTicket; // L'agent doit d'abord traiter ce ticket
    }
    // A customer sent back to this agent (helpers/transfer.js) comes before the queue
    const returned = transfer.returnedFor(agentID);
    if (returned) {
        return await assignTicket(await store.tickets.instance(returned.id), agentID, agent.agentCounter, screensForAgent(agent));
    }

    let priorityServiceList = agent.priorityServiceCodeList;
    let serviceCodeList = agent.serviceCodeList;

    if (treatPriorityAsRegular === "yes") {
        // Fusion des deux listes (pas de priorité)
        const mergedServiceList = [...new Set([...priorityServiceList, ...serviceCodeList])];
        // Cherche le ticket NEW le plus ancien dont le service est dans la liste fusionnée
        const ticketToAssign = await oldestNewTicket(mergedServiceList);
        if (!ticketToAssign) {
            throw new Error('No available tickets');
        }
        return await assignTicket(ticketToAssign, agentID, agent.agentCounter, screensForAgent(agent));
    } else {
        // Priorité d'abord, puis régulier
        // Cherche ticket prioritaire
        let ticket = await oldestNewTicket(priorityServiceList);
        // Si pas de ticket prioritaire, cherche ticket régulier
        if (!ticket) {
            ticket = await oldestNewTicket(serviceCodeList);
        }
        if (!ticket) {
            throw new Error('No available tickets');
        }
        return await assignTicket(ticket, agentID, agent.agentCounter, screensForAgent(agent));
    }
}

// File d’attente pour gérer les demandes /ticketForMe
const requestQueue = [];
let processing = false;

/*
 * One request that never settles (MySQL stuck, lost connection) would block every agent
 * behind it. After this delay the request fails and the queue moves on; the stuck write may
 * still finish later, and the agent then gets that ticket back as its assigned ticket.
 */
const QUEUE_ITEM_TIMEOUT_MS = 15000;

function withTimeout(promise, ms) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
            const err = new Error('Ticket assignment timed out, please try again');
            err.name = 'QueueTimeoutError';
            reject(err);
        }, ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function processQueue() {
    if (processing || requestQueue.length === 0) return;
    processing = true;

    const { resolve, reject, agentID, treatPriorityAsRegular } = requestQueue.shift();
    try {
        const ticket = await withTimeout(assignNextTicketToAgent(agentID, treatPriorityAsRegular), QUEUE_ITEM_TIMEOUT_MS);
        resolve(ticket);
    } catch (err) {
        reject(err);
    } finally {
        processing = false;
        processQueue(); // Traiter la demande suivante
    }
}

/*
 * Ticket creation. Numbers restart at local midnight (same day boundary as the daily
 * counts and lists): number = highest number taken since midnight + 1, in one sequence or one per
 * prefix, with the service prefix in the shown number (label) as set by helpers/numbering.js.
 * Token mode (helpers/tokens.js): the number is the pre-printed token's number, given as
 * `tokenNumber`; the token must exist, be active and not be held by an open ticket of today.
 * Creations run one at a time (this backend is the only writer), so two kiosks printing at
 * the same moment can never get the same number (or the same token): the in-memory store is
 * updated inside Ticket.create, before the next creation computes its number.
 */
let creationChain = Promise.resolve();

function createTicket(serviceID, { tokenNumber } = {}) {
    const run = creationChain.then(() => createTicketNow(serviceID, tokenNumber));
    creationChain = run.catch(() => {}); // a failed creation must not block the next ones
    return run;
}

async function createTicketNow(serviceID, tokenNumber) {
    if (serviceID === undefined || serviceID === null || serviceID === '') {
        const error = new Error('serviceID is required');
        error.name = 'ValidationError';
        throw error;
    }
    if (!store.services.get(serviceID)) {
        const error = new Error(`Service not found: ${serviceID}`);
        error.name = 'ServiceNotFoundError';
        throw error;
    }

    const values = { serviceID, statusID: TICKET_STATUS.NEW };
    if (tokens.queueMode() === 'token') {
        const token = tokens.tokenForNewTicket(tokenNumber);
        Object.assign(values, { number: token.number, tokenID: token.id, prefix: null, label: numbering.labelOf(null, token.number) });
    } else {
        // A kiosk still in token mode after a switch: make it reload the mode instead of guessing
        if (tokenNumber !== undefined && tokenNumber !== null && tokenNumber !== '') {
            throw tokens.tokenError('TOKEN_MODE_OFF', 'Token mode is off: tickets are printed', 409);
        }
        Object.assign(values, numbering.nextTicketNumber(serviceID)); // number, prefix, label
    }
    const newTicket = await Ticket.create(values);
    await logHistory(newTicket.id, newTicket.statusID, newTicket.agentID, newTicket.serviceID, "CREATE");
    return newTicket;
}

// Routes

// Créer un nouveau ticket
router.post('/', async (req, res) => {
    try {
        const { serviceID, tokenNumber, phone, language } = req.body || {};
        const newTicket = await createTicket(serviceID, { tokenNumber });
        console.log(`Created ticket ${newTicket.id} (#${newTicket.number}${newTicket.tokenID ? ', token' : ''})`);
        // Modules may add to the answer (Pro SMS: the phone number); the ticket is taken whatever happens there
        const extra = await modules.ticketCreated(newTicket, { phone, language });
        res.status(201).json({ ...newTicket.toJSON(), sms: false, ...extra });
    } catch (err) {
        console.error('Error creating ticket:', err.message);
        if (err.name === 'TokenError') {
            return res.status(err.status).json({ error: err.message, code: err.code, ...(err.ticket ? { ticket: err.ticket } : {}) });
        }
        res.status(400).json({ error: err.message });
    }
});

// Liste de tous les tickets avec filtres et pagination
router.get('/list', async (req, res) => {
    try {
        const { 
            startDate, 
            endDate, 
            agentID, 
            serviceID, 
            statusID,
            page = 1,
            limit = 50
        } = req.query;

        // Build where clause
        const where = {};
        
        // Default to today's tickets if no date range provided
        if (!startDate && !endDate) {
            const todayStart = new Date();
            todayStart.setHours(0, 0, 0, 0);
            const todayEnd = new Date(todayStart);
            todayEnd.setDate(todayStart.getDate() + 1);
            where.createdAt = {
                [Op.gte]: todayStart,
                [Op.lt]: todayEnd
            };
        } else {
            // Apply custom date range
            if (startDate) {
                const start = new Date(startDate);
                start.setHours(0, 0, 0, 0);
                where.createdAt = { [Op.gte]: start };
            }
            if (endDate) {
                const end = new Date(endDate);
                end.setHours(23, 59, 59, 999);
                where.createdAt = where.createdAt 
                    ? { ...where.createdAt, [Op.lte]: end }
                    : { [Op.lte]: end };
            }
        }

        // Apply other filters
        if (agentID) where.agentID = agentID;
        if (serviceID) where.serviceID = serviceID;
        if (statusID !== undefined) where.statusID = statusID;

        // Pagination with max limit enforcement
        const maxLimit = 100; // Prevent excessive queries
        const offset = (parseInt(page) - 1) * parseInt(limit);
        const limitNum = Math.min(parseInt(limit), maxLimit);

        let count;
        let rows;
        const lowerBound = where.createdAt && where.createdAt[Op.gte];
        if (store.tickets.covers(lowerBound)) {
            // Range starts today or later: everything is in memory
            const upper = where.createdAt[Op.lt] || where.createdAt[Op.lte];
            const upperStrict = !!where.createdAt[Op.lt];
            const matches = store.tickets.filter(t => {
                const created = new Date(t.createdAt);
                if (created < lowerBound) return false;
                if (upper && (upperStrict ? created >= upper : created > upper)) return false;
                if (agentID && !sameNum(t.agentID, agentID)) return false;
                if (serviceID && !sameNum(t.serviceID, serviceID)) return false;
                if (statusID !== undefined && !sameNum(t.statusID, statusID)) return false;
                return true;
            }, { desc: true });
            count = matches.length;
            rows = matches.slice(offset, offset + limitNum).map(t => {
                const service = store.services.get(t.serviceID);
                const agent = t.agentID != null ? store.agents.get(t.agentID) : null;
                return {
                    ...t,
                    service: service ? {
                        serviceCode: service.serviceCode,
                        description: service.description,
                        title_en: service.title_en,
                        title_fr: service.title_fr,
                        title_mg: service.title_mg
                    } : null,
                    agent: agent ? { agentID: agent.agentID, agentName: agent.agentName, agentCounter: agent.agentCounter } : null
                };
            });
        } else {
            // History (range starting before today): database
            const result = await Ticket.findAndCountAll({
                where,
                include: [
                    {
                        model: db.Services,
                        as: 'service',
                        attributes: ['serviceCode', 'description', 'title_en', 'title_fr', 'title_mg'],
                        required: false
                    },
                    {
                        model: db.Agent,
                        as: 'agent',
                        attributes: ['agentID', 'agentName', 'agentCounter'],
                        required: false
                    }
                ],
                order: [['createdAt', 'DESC'], ['id', 'DESC']], // same order as the memory path
                limit: limitNum,
                offset: offset
            });
            count = result.count;
            rows = result.rows.map(r => r.toJSON());
        }

        // Enrich tickets with SLA information (services/SLAs from memory)
        const enrichedTickets = rows.map(ticket => ({ ...ticket, sla: withSLA(ticket) }));

        res.status(200).send({
            tickets: enrichedTickets,
            pagination: {
                total: count,
                page: parseInt(page),
                limit: limitNum,
                totalPages: Math.ceil(count / limitNum)
            }
        });
    } catch (err) {
        console.error('Error fetching tickets:', err);
        res.status(400).send({ error: err.message });
    }
});

// Get breached waiting SLA ticket (agent override option)
router.get('/breached/waiting', async (req, res) => {
    try {
        const breachedTicket = findBreachedWaitingTicket();
        
        if (!breachedTicket) {
            return res.status(404).json({ error: 'No breached waiting SLA tickets' });
        }

        res.status(200).json({
            ticket: breachedTicket,
            sla: withSLA(breachedTicket)
        });
    } catch (err) {
        console.error('Error fetching breached ticket:', err);
        res.status(400).json({ error: err.message });
    }
});

// Get single ticket with SLA details
router.get('/:id/sla', async (req, res) => {
    try {
        const ticket = store.tickets.get(req.params.id) || await Ticket.findByPk(req.params.id);
        if (!ticket) {
            return res.status(404).send({ error: 'Ticket not found' });
        }

        res.status(200).send({
            ticket,
            sla: withSLA(ticket)
        });
    } catch (err) {
        console.error('Error fetching ticket SLA:', err);
        res.status(400).send({ error: err.message });
    }
});

const COMMENT_MAX_LENGTH = 4000;

async function addComment(ticketID, agentID, text) {
    const clean = String(text ?? '').trim();
    if (!clean) return null;
    const comment = await db.TicketComment.create({
        ticketID,
        agentID: agentID ?? null,
        text: clean.slice(0, COMMENT_MAX_LENGTH)
    });
    return comment.toJSON();
}

// Full ticket page (admin): ticket + history + wrap-up codes + comments, in one call
router.get('/:id(\\d+)/details', auth, async (req, res) => {
    try {
        const id = Number(req.params.id);
        const ticket = store.tickets.get(id) || (await Ticket.findByPk(id, { raw: true }));
        if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

        const byTicket = { where: { ticketID: id }, raw: true };
        const [history, wrapUps, comments, data] = await Promise.all([
            db.TicketHistory.findAll({ ...byTicket, order: [['createdAt', 'ASC'], ['id', 'ASC']] }),
            db.TicketWrapUpCode.findAll({ ...byTicket, order: [['createdAt', 'ASC'], ['id', 'ASC']] }),
            db.TicketComment.findAll({ ...byTicket, order: [['createdAt', 'ASC'], ['id', 'ASC']] }),
            db.TicketData.findAll({ ...byTicket, order: [['createdAt', 'ASC'], ['id', 'ASC']] })
        ]);
        // Modules may add details (Pro SMS: the masked phone number); sms stays null without them
        const extra = await modules.ticketDetails(id);
        res.json({ ...buildTicketDetails(ticket, { history, wrapUps, comments, data }), sms: null, ...extra });
    } catch (err) {
        console.error('Error fetching ticket details:', err);
        res.status(500).json({ error: err.message });
    }
});

router.post('/:id(\\d+)/comments', auth, async (req, res) => {
    try {
        const id = Number(req.params.id);
        const exists = store.tickets.get(id) || (await Ticket.findByPk(id, { attributes: ['id'] }));
        if (!exists) return res.status(404).json({ error: 'Ticket not found' });
        const comment = await addComment(id, req.agent?.agentID, req.body?.text);
        if (!comment) return res.status(400).json({ error: 'Comment text is required' });
        res.status(201).json(comment);
    } catch (err) {
        console.error('Error adding ticket comment:', err);
        res.status(400).json({ error: err.message });
    }
});

// Assignation manuelle d'un ticket
router.put('/:id/assign', auth, async (req, res) => {
    try {
        const { newStatusCode, newCounterName, newAgentId, agentID, counterName, statusID } = req.body;
        const ticket = await store.tickets.instance(req.params.id);

        if (!ticket) {
            return res.status(404).send({ error: 'Ticket not found' });
        }

        // Allow flexible payload keys from different clients
        const nextAgentId = newAgentId !== undefined ? newAgentId : agentID;
        const nextCounterName = newCounterName !== undefined ? newCounterName : counterName;
        const nextStatusId = newStatusCode !== undefined ? newStatusCode : statusID;

        if (nextCounterName !== undefined) ticket.counterName = nextCounterName;
        if (nextStatusId !== undefined) ticket.statusID = nextStatusId;
        if (nextAgentId !== undefined) ticket.agentID = nextAgentId;

        // SLA clock: assignedAt is the first time the customer was taken in charge. A transfer
        // to another agent keeps it (the customer is no longer waiting); back in the queue clears it.
        if (ticket.agentID === null || ticket.agentID === undefined || Number(ticket.statusID) === TICKET_STATUS.NEW) {
            ticket.assignedAt = null;
        } else if (!ticket.assignedAt && ![TICKET_STATUS.CLOSED, TICKET_STATUS.CANCELLED].includes(Number(ticket.statusID))) {
            ticket.assignedAt = new Date();
        }

        await ticket.save();
        await logHistory(ticket.id, ticket.statusID, ticket.agentID, ticket.serviceID, 'ASSIGN');

        res.status(200).send(ticket);
    } catch (err) {
        res.status(400).send({ error: err.message });
    }
});

// Update ticket (protected) - allows updating serviceID and other fields
// Constrain :id to digits to avoid catching routes like /changeStatus
router.put('/:id(\\d+)', auth, async (req, res) => {
    try {
        const ticket = await store.tickets.instance(req.params.id);

        if (!ticket) {
            return res.status(404).send({ error: 'Ticket not found' });
        }

        const { serviceID, notes } = req.body;
        const oldServiceID = ticket.serviceID;

        // Update allowed fields
        if (serviceID !== undefined) {
            ticket.serviceID = serviceID;
        }
        await ticket.save();
        // Tickets have no notes column: notes become a comment (they used to be dropped)
        if (notes !== undefined) await addComment(ticket.id, req.agent?.agentID, notes);
        
        // Log if service was changed
        if (serviceID !== undefined && serviceID !== oldServiceID) {
            await logHistory(ticket.id, ticket.statusID, ticket.agentID, ticket.serviceID, `SERVICE CHANGED: ${oldServiceID} -> ${serviceID}`);
        }

        res.status(200).send(ticket);
    } catch (err) {
        console.error('Error updating ticket:', err);
        res.status(400).send({ error: err.message });
    }
});

// Demande de ticket par un agent
// protect with auth so only authenticated agents can request tickets
router.post('/ticketForMe', auth, async (req, res) => {
    const { agentID, treatPriorityAsRegular } = req.body;
    // prefer agentID from token for security (fall back to body if needed)
    const tokenAgentID = req.agent && req.agent.agentID;
    const effectiveAgentID = tokenAgentID || agentID;
    if (!effectiveAgentID) {
        return res.status(400).json({ error: 'agentID is required' });
    }

    // Fetch agent to validate existence
    let agent;
    try {
        agent = await findAgent(effectiveAgentID);
    } catch (err) {
        return res.status(404).json({ error: 'Agent not found' });
    }

    // Met à jour le champ en base si la valeur envoyée est différente
    if (typeof treatPriorityAsRegular !== 'undefined' && agent.treatPriorityAsRegular !== treatPriorityAsRegular) {
        // Model.update fires the store hook, so memory is refreshed before we continue
        await Agent.update({ treatPriorityAsRegular }, { where: { agentID: agent.agentID } });
        agent.treatPriorityAsRegular = treatPriorityAsRegular;
    }

    // Calling the next customer means the agent is working (Pro presence: back to "active")
    await modules.agentAction(agent);

    // Utilise la valeur en base (toujours à jour)
    const treatPriority = agent.treatPriorityAsRegular || 'no';

    const promise = new Promise((resolve, reject) => {
        requestQueue.push({ resolve, reject, agentID: effectiveAgentID, treatPriorityAsRegular: treatPriority });
    });

    processQueue();

    promise
        .then(async ticket => {
            // Check if there's a breached ticket to suggest
            const breachedTicket = findBreachedWaitingTicket();
            let breachSuggestion = null;

            if (breachedTicket && breachedTicket.id !== ticket.id) {
                const breachSLA = calculateTicketSLASync(breachedTicket);
                breachSuggestion = {
                    ticketID: breachedTicket.id,
                    ticketNumber: breachedTicket.label || breachedTicket.number,
                    serviceID: breachedTicket.serviceID,
                    breachMinutes: breachSLA.waitingTimeElapsed - breachSLA.maxWaitingTime,
                    message: `⚠️ Ticket #${breachedTicket.label || breachedTicket.number} has breached waiting SLA by ${breachSLA.waitingTimeElapsed - breachSLA.maxWaitingTime} minutes`
                };
            }

            res.status(200).json({
                ticket,
                breachSuggestion
            });
        })
        .catch(err => {
            console.error('Error:', err);
            if (err.name === 'AgentNotFoundError' || err.message === 'Agent not found') {
                res.status(404).send({ error: err.message });
            } else if (err.name === 'NoCounterAssignedError') {
                res.status(400).send({ error: err.message });
            } else if (err.name === 'QueueTimeoutError') {
                res.status(503).send({ error: err.message });
            } else if (err.message === 'No available tickets') {
                res.status(404).send({ error: err.message });
            } else {
                res.status(400).send({ error: err.message });
            }
        });
});

// Accept breached ticket override (agent takes breached ticket instead of next in queue)
router.post('/takeBreach/:ticketID', auth, async (req, res) => {
    try {
        const { ticketID } = req.params;
        const tokenAgentID = req.agent && req.agent.agentID;
        
        if (!tokenAgentID) {
            return res.status(400).json({ error: 'agentID is required' });
        }

        const agent = await findAgent(tokenAgentID);
        const ticket = await store.tickets.instance(ticketID);

        if (!ticket) {
            return res.status(404).json({ error: 'Ticket not found' });
        }

        // Check if ticket is still NEW
        if (ticket.statusID !== TICKET_STATUS.NEW) {
            return res.status(400).json({ error: 'Ticket is no longer available' });
        }

        // Assign the breached ticket to agent
        const assignedTicket = await assignTicket(ticket, tokenAgentID, agent.agentCounter, screensForAgent(agent));
        
        res.status(200).json({
            ticket: assignedTicket,
            message: 'Breached ticket assigned successfully'
        });
    } catch (err) {
        console.error('Error accepting breach ticket:', err);
        res.status(400).json({ error: err.message });
    }
});

// Changer le statut d'un ticket (protected)
router.put('/changeStatus', auth, async (req, res) => {
    try {
        const { ticketID, newStatusID } = req.body;
        if (!ticketID || newStatusID === undefined) {
            return res.status(400).send({ error: 'ticketID and newStatusID are required' });
        }

        const updatedTicket = await updateTicketStatus(ticketID, newStatusID);
        res.status(200).send(updatedTicket);
    } catch (err) {
        console.error('Error:', err);
        if (err.message === 'Ticket not found') {
            res.status(404).send({ error: err.message });
        } else {
            res.status(400).send({ error: 'An error occurred' });
        }
    }
});

/*
 * Transfers (helpers/transfer.js), protected:
 *   PUT /tickets/:id/transfer  { toAgentID }                                  to one agent
 *                              { toServiceID, urgent?, returnToMe? }          to a service's queue
 *   PUT /tickets/:id/return    back to the agent who asked for it (returnToMe)
 *   PUT /tickets/:id/accept    the agent takes a ticket transferred to them
 */
const transferError = (res, err) => {
    if (err instanceof transfer.TransferError) return res.status(err.status).json({ error: err.message });
    console.error('Transfer error:', err);
    return res.status(400).json({ error: 'An error occurred' });
};

router.put('/:id(\\d+)/transfer', auth, async (req, res) => {
    try {
        const { toAgentID, toServiceID, urgent, returnToMe } = req.body || {};
        const byAgentID = req.agent && req.agent.agentID;
        let ticket;
        if (toAgentID !== undefined && toAgentID !== null && toAgentID !== '') {
            ticket = await transfer.toAgent(req.params.id, Number(toAgentID), { byAgentID });
        } else if (toServiceID !== undefined && toServiceID !== null && toServiceID !== '') {
            ticket = await transfer.toService(req.params.id, Number(toServiceID), { urgent: !!urgent, returnToMe: !!returnToMe, byAgentID });
        } else {
            return res.status(400).json({ error: 'toAgentID or toServiceID is required' });
        }
        res.status(200).json(ticket);
    } catch (err) {
        transferError(res, err);
    }
});

router.put('/:id(\\d+)/return', auth, async (req, res) => {
    try {
        const { ticket, to } = await transfer.returnToOrigin(req.params.id);
        res.status(200).json({ ticket, to });
    } catch (err) {
        transferError(res, err);
    }
});

router.put('/:id(\\d+)/accept', auth, async (req, res) => {
    try {
        const agentID = req.agent && req.agent.agentID;
        const ticket = await store.tickets.instance(req.params.id);
        if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
        if (Number(ticket.statusID) !== TICKET_STATUS.TRANSFERRED || Number(ticket.agentID) !== Number(agentID)) {
            return res.status(400).json({ error: 'This ticket is not waiting for you' });
        }
        if (await getAssignedTicket(agentID)) {
            return res.status(400).json({ error: 'Finish your current customer first' });
        }
        const agent = await findAgent(agentID);
        res.status(200).json(await assignTicket(ticket, agentID, agent.agentCounter, screensForAgent(agent)));
    } catch (err) {
        transferError(res, err);
    }
});

// Réinjection du ticket en file d'attente (protected)
router.put('/requeue', auth, async (req, res) => {
    try {
        const { ticketID } = req.body;
        if (!ticketID) {
            return res.status(400).send({ error: 'ticketID is required' });
        }

        const requeuedTicket = await requeueTicket(ticketID);
        res.status(200).send(requeuedTicket);
    } catch (err) {
        console.error('Error:', err);
        if (err.message === 'Ticket not found') {
            res.status(404).send({ error: err.message });
        } else {
            res.status(400).send({ error: 'An error occurred' });
        }
    }
});

// Appel ou rappel d'un ticket sur un écran (protected)
router.put('/call', auth, async (req, res) => {
    try {
        const { ticketID, screenId } = req.body;
        if (!ticketID) {
            return res.status(400).send({ error: 'ticketID is required' });
        }

        const calledTicket = await callOrRecallTicket(ticketID, screenId);
        res.status(200).send(calledTicket);
    } catch (err) {
        console.error('Error:', err);
        if (err.message === 'Ticket not found') {
            res.status(404).send({ error: err.message });
        } else {
            res.status(400).send({ error: 'An error occurred' });
        }
    }
});

// Marquer un ticket comme affiché (no auth required - screen operations are public)
router.put('/showed', async (req, res) => {
    try {
        const { ticketID } = req.body;
        if (!ticketID) {
            return res.status(400).send({ error: 'ticketID is required' });
        }

        const showedTicket = await showed(ticketID);
        res.status(200).send(showedTicket);
    } catch (err) {
        console.error('Error:', err);
        if (err.message === 'Ticket not found') {
            res.status(404).send({ error: err.message });
        } else {
            res.status(400).send({ error: 'An error occurred' });
        }
    }
});

// Compteurs de tickets pour un agent (protected)
router.get('/ticketCounts/:agentID', auth, async (req, res) => {
    try {
        const { agentID } = req.params;
        // enforce token agent or same agentID
        const tokenAgentID = req.agent && req.agent.agentID;
        const effectiveAgentID = tokenAgentID || agentID;
        const counts = await getTicketCounts(effectiveAgentID);
        res.status(200).send(counts);
    } catch (err) {
        console.error('Error:', err);
        if (err.name === 'AgentNotFoundError') {
            res.status(404).send({ error: err.message });
        } else {
            res.status(400).send({ error: 'An error occurred' });
        }
    }
});

// Counter forecast: upcoming tickets per counter with an estimated time (helpers/counterForecast.js).
// Query: depth = tickets predicted per counter (1-10, default 3).
const sendCounterForecast = async (req, res) => {
    try {
        res.status(200).json(await buildCounterForecast({ depth: req.query.depth }));
    } catch (err) {
        console.error('Error building counter forecast:', err);
        res.status(400).json({ error: err.message });
    }
};
router.get('/counterForecast', auth, sendCounterForecast);
router.get('/counterForecastPublic', sendCounterForecast);

// New route to get daily ticket statistics (uses plain JS dates)
router.get('/dailyStats', async (req, res) => {
    try {
        const todayStart = new Date();
        todayStart.setHours(0,0,0,0);
        const tomorrowStart = new Date(todayStart);
        tomorrowStart.setDate(todayStart.getDate() + 1);

        // Today's tickets are all in memory
        const isToday = (t) => { const d = new Date(t.createdAt); return d >= todayStart && d < tomorrowStart; };
        const totalTickets = store.tickets.count(isToday);
        const openTickets = store.tickets.count(t => isToday(t) && t.statusID === TICKET_STATUS.NEW);
        const closedTickets = store.tickets.count(t => isToday(t) && t.statusID === TICKET_STATUS.CLOSED);

        res.status(200).send({
            totalTickets,
            openTickets,
            closedTickets,
            date: todayStart.toISOString().slice(0,10)
        });
    } catch (err) {
        console.error('Error computing dailyStats:', err);
        res.status(500).send({ error: 'An error occurred' });
    }
});

// New route to get ticket statistics
router.get('/stats', async (req, res) => {
    try {
        // All-time aggregates: computed once, recomputed after a ticket is created / changes status
        res.status(200).send(await store.memo('tickets:stats', ['Ticket:status'], computeStats));
    } catch (err) {
        console.error('Error:', err);
        res.status(500).send({ error: 'An error occurred' });
    }
});

async function computeStats() {
    {
        const totalTickets = await Ticket.count();
        const openTickets = await Ticket.count({ where: { statusID: TICKET_STATUS.NEW } });
        const closedTickets = await Ticket.count({ where: { statusID: TICKET_STATUS.CLOSED } });

        // Calculate average resolution time using database aggregation instead of fetching all tickets
        const avgResult = await Ticket.findOne({
            attributes: [
                [
                    Sequelize.fn('AVG',
                        Sequelize.literal('TIMESTAMPDIFF(SECOND, createdAt, updatedAt)')
                    ),
                    'avgSeconds'
                ]
            ],
            where: {
                statusID: TICKET_STATUS.CLOSED,
                createdAt: { [Op.ne]: null },
                updatedAt: { [Op.ne]: null },
                // Only consider tickets where updatedAt > createdAt
                [Op.and]: Sequelize.literal('updatedAt > createdAt')
            },
            raw: true
        });

        const averageResolutionTimeMs = avgResult && avgResult.avgSeconds 
            ? Math.round(avgResult.avgSeconds * 1000) 
            : 0;

        function msToTime(duration) {
            if (!duration) return 'N/A';
            const seconds = Math.floor((duration / 1000) % 60),
                minutes = Math.floor((duration / (1000 * 60)) % 60),
                hours = Math.floor(duration / (1000 * 60 * 60));

            const parts = [];
            if (hours) parts.push(`${hours}h`);
            if (minutes) parts.push(`${minutes}m`);
            parts.push(`${seconds}s`);
            return parts.join(' ');
        }

        const averageResolutionTime = msToTime(averageResolutionTimeMs);

        return {
            totalTickets,
            openTickets,
            closedTickets,
            averageResolutionTime
        };
    }
}

// Get service analytics (top demanded and time-consuming services)
router.get('/serviceAnalytics', async (req, res) => {
    try {
        // All-time aggregates: recomputed only after tickets or services change
        res.status(200).send(await store.memo('tickets:serviceAnalytics', ['Ticket:status', 'Services'], computeServiceAnalytics));
    } catch (err) {
        console.error('Error computing service analytics:', err);
        res.status(500).send({ error: 'An error occurred', details: err.message });
    }
});

async function computeServiceAnalytics() {
    {
        // Get all services for mapping
        const allServices = store.services.all();
        const serviceMap = {};
        allServices.forEach(s => {
            serviceMap[s.serviceCode] = s.description || s.titleEN || s.titleFR || s.titleMG || `Service ${s.serviceCode}`;
        });

        // Get top 5 most demanded services (by ticket count)
        const demandedServices = await Ticket.findAll({
            attributes: [
                'serviceID',
                [db.sequelize.fn('COUNT', db.sequelize.col('serviceID')), 'count']
            ],
            group: ['serviceID'],
            order: [[db.sequelize.literal('count'), 'DESC']],
            limit: 5,
            raw: true
        });

        const topDemanded = demandedServices.map(s => ({
            serviceID: s.serviceID,
            serviceName: serviceMap[s.serviceID] || `Service ${s.serviceID}`,
            count: parseInt(s.count)
        }));

        // Get top 5 time-consuming services (based on closed tickets)
        const closedTickets = await Ticket.findAll({
            where: {
                statusID: TICKET_STATUS.CLOSED,
                createdAt: { [Op.ne]: null },
                updatedAt: { [Op.ne]: null }
            },
            raw: true
        });

        // Calculate average processing time per service
        const serviceTimeMap = {};
        closedTickets.forEach(ticket => {
            const created = new Date(ticket.createdAt).getTime();
            const updated = new Date(ticket.updatedAt).getTime();
            const duration = updated - created;
            
            if (duration > 0) {
                if (!serviceTimeMap[ticket.serviceID]) {
                    serviceTimeMap[ticket.serviceID] = { total: 0, count: 0 };
                }
                serviceTimeMap[ticket.serviceID].total += duration;
                serviceTimeMap[ticket.serviceID].count += 1;
            }
        });

        // Calculate averages and sort
        const serviceTimeList = Object.keys(serviceTimeMap).map(serviceID => ({
            serviceID: parseInt(serviceID),
            serviceName: serviceMap[serviceID] || `Service ${serviceID}`,
            avgTimeMs: Math.round(serviceTimeMap[serviceID].total / serviceTimeMap[serviceID].count),
            count: serviceTimeMap[serviceID].count
        }));

        serviceTimeList.sort((a, b) => b.avgTimeMs - a.avgTimeMs);
        const topTimeConsuming = serviceTimeList.slice(0, 5);

        // Format time for display
        const formatTime = (ms) => {
            const minutes = Math.floor(ms / (1000 * 60));
            const seconds = Math.floor((ms / 1000) % 60);
            if (minutes > 0) return `${minutes}m ${seconds}s`;
            return `${seconds}s`;
        };

        topTimeConsuming.forEach(s => {
            s.avgTime = formatTime(s.avgTimeMs);
        });

        return {
            topDemanded,
            topTimeConsuming
        };
    }
}

// Get queue tickets for agent (all NEW tickets with filtering info)
router.get('/queue/:agentID', auth, async (req, res) => {
    try {
        const agentID = req.params.agentID;
        console.log('Queue endpoint called for agentID:', agentID);
        const agent = await findAgent(agentID);
        
        if (!agent) {
            console.log('Agent not found for agentID:', agentID);
            return res.status(404).send({ error: 'Agent not found' });
        }

        // Get all agents once (cache for all tickets) instead of per-ticket lookup
        const allAgents = store.agents.all().map(modules.agentView);

        // Get all new tickets in queue (oldest first, max 100)
        const queueTickets = transfer.urgentFirst(store.tickets.filter(t => t.statusID === TICKET_STATUS.NEW)).slice(0, 100);

        console.log('Found', queueTickets.length, 'new tickets in queue');

        // Categorize unassigned queue tickets by agent eligibility and find all agents who can handle each
        const categorized = queueTickets.map(ticket => {
            const isPriority = agent.priorityServiceCodeList.includes(ticket.serviceID);
            const isRegular = agent.serviceCodeList.includes(ticket.serviceID);
            
            // Determine eligibility for current agent
            let category = 'other'; // not eligible for this agent (service not in priority or regular lists)
            if (isPriority) {
                category = 'priority';
            } else if (isRegular) {
                category = 'regular';
            }

            // Find all agents who can handle this ticket (using cached agents list)
            const eligibleAgents = allAgents.filter(a => 
                a.priorityServiceCodeList.includes(ticket.serviceID) || 
                a.serviceCodeList.includes(ticket.serviceID)
            ).map(a => ({
                agentID: a.agentID,
                agentName: a.agentName,
                canHandle: true
            }));

            return {
                ...ticket,
                category, // priority | regular | other (ineligible)
                eligibleAgents // list of agents who can handle this ticket
            };
        });

        console.log('Categorized tickets:', categorized.map(t => ({ number: t.number, category: t.category, eligibleAgents: t.eligibleAgents.length })));

        res.status(200).send({
            tickets: categorized,
            agentServiceCodes: {
                priority: agent.priorityServiceCodeList,
                regular: agent.serviceCodeList
            }
        });
    } catch (err) {
        console.error('Error fetching queue tickets:', err);
        res.status(500).send({ error: 'An error occurred', details: err.message });
    }
});

// Internal functions, exported for the tests
Object.assign(router, {
    findAgent,
    getTicketCounts,
    assignTicket,
    updateTicketStatus,
    requeueTicket,
    createTicket,
    findBreachedWaitingTicket,
    assignNextTicketToAgent
});

/** Next ticket for an agent, through the same queue as POST /ticketForMe (used by the demo simulator). */
function queueNextTicket(agentID, treatPriorityAsRegular = 'no') {
    const promise = new Promise((resolve, reject) => {
        requestQueue.push({ resolve, reject, agentID, treatPriorityAsRegular });
    });
    processQueue();
    return promise;
}

// Demo mode (helpers/demoSimulator.js): live activity goes through the same code as kiosks and agents
router.ticketActions = { createTicket, queueNextTicket, updateTicketStatus, callOrRecallTicket, TICKET_STATUS };

module.exports = router;