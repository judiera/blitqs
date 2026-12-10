/**
 * Schema / data fixes run at startup. sequelize.sync({ force: false }) creates missing
 * tables but never changes existing columns, so model changes on existing tables need a
 * step here. Every fix checks first and does nothing once applied.
 */
const db = require('../models');

const tableName = (model) => {
    const t = model.getTableName();
    return typeof t === 'string' ? t : t.tableName;
};

/**
 * TicketHistories.agentID used to be NOT NULL, so history rows of tickets without an agent
 * (CREATE, REQUEUE, SHOWED of an unassigned ticket) were rejected and silently lost.
 */
async function allowHistoryWithoutAgent() {
    const qi = db.sequelize.getQueryInterface();
    const table = tableName(db.TicketHistory);
    const columns = await qi.describeTable(table);
    if (!columns.agentID || columns.agentID.allowNull) return false;
    await qi.changeColumn(table, 'agentID', { type: db.Sequelize.INTEGER, allowNull: true });
    console.log(`[SchemaFixes] ${table}.agentID now accepts NULL`);
    return true;
}

/**
 * Rebuild the CREATE history row of every ticket that has none (lost because of the bug
 * above). Dated at the ticket's creation; the service is the one chosen at the kiosk, i.e.
 * the "from" side of the first SERVICE CHANGED entry when the service was changed later.
 */
async function backfillCreateHistory() {
    const tickets = tableName(db.Ticket);
    const history = tableName(db.TicketHistory);
    // QueryTypes.INSERT resolves to [insertId, affectedRows]
    const [, affectedRows] = await db.sequelize.query(`
        INSERT INTO \`${history}\` (ticketID, statusID, agentID, newServiceID, message, createdAt, updatedAt)
        SELECT t.id, 0, NULL,
               COALESCE((
                   SELECT CAST(SUBSTRING_INDEX(SUBSTRING_INDEX(h.message, ': ', -1), ' -> ', 1) AS UNSIGNED)
                   FROM \`${history}\` h
                   WHERE h.ticketID = t.id AND h.message LIKE 'SERVICE CHANGED:%'
                   ORDER BY h.createdAt, h.id
                   LIMIT 1
               ), t.serviceID),
               'CREATE', t.createdAt, t.createdAt
        FROM \`${tickets}\` t
        WHERE NOT EXISTS (SELECT 1 FROM \`${history}\` c WHERE c.ticketID = t.id AND c.message = 'CREATE')
    `, { type: db.Sequelize.QueryTypes.INSERT });
    const inserted = affectedRows || 0;
    if (inserted) console.log(`[SchemaFixes] rebuilt ${inserted} missing CREATE history row(s)`);
    return inserted;
}

/** Agents.allowedCounters (counters an agent may work at; NULL = all) was added on 2026-12-07. */
async function addAgentAllowedCounters() {
    const qi = db.sequelize.getQueryInterface();
    const table = tableName(db.Agent);
    const columns = await qi.describeTable(table);
    if (columns.allowedCounters) return false;
    await qi.addColumn(table, 'allowedCounters', { type: db.Sequelize.TEXT, allowNull: true, defaultValue: null });
    console.log(`[SchemaFixes] added ${table}.allowedCounters`);
    return true;
}

/** Agents.presenceStatus / presenceUntil / presenceNote / presenceChangedAt (added 2026-12-10, helpers/presence.js). */
async function addAgentPresence() {
    const qi = db.sequelize.getQueryInterface();
    const table = tableName(db.Agent);
    const columns = await qi.describeTable(table);
    const S = db.Sequelize;
    const wanted = {
        presenceStatus: { type: S.STRING(10), allowNull: false, defaultValue: 'active' },
        presenceUntil: { type: S.DATE, allowNull: true, defaultValue: null },
        presenceNote: { type: S.STRING(120), allowNull: true, defaultValue: null },
        presenceChangedAt: { type: S.DATE, allowNull: true, defaultValue: null },
    };
    let added = false;
    for (const [name, spec] of Object.entries(wanted)) {
        if (columns[name]) continue;
        await qi.addColumn(table, name, spec);
        console.log(`[SchemaFixes] added ${table}.${name}`);
        added = true;
    }
    return added;
}

/**
 * Tickets.assignedAt (added 2026-12-07): the SLA used updatedAt as the assignment time, so any
 * later update (hold, note, service change) restarted the resolving timer. When the column is
 * added, existing assigned tickets get the time of their last ASSIGN history row.
 */
async function addTicketAssignedAt() {
    const qi = db.sequelize.getQueryInterface();
    const table = tableName(db.Ticket);
    const columns = await qi.describeTable(table);
    if (columns.assignedAt) return false;
    await qi.addColumn(table, 'assignedAt', { type: db.Sequelize.DATE, allowNull: true, defaultValue: null });
    const history = tableName(db.TicketHistory);
    await db.sequelize.query(`
        UPDATE \`${table}\` t
        SET t.assignedAt = (
            SELECT MAX(h.createdAt) FROM \`${history}\` h
            WHERE h.ticketID = t.id AND h.message = 'ASSIGN'
        )
        WHERE t.agentID IS NOT NULL AND t.statusID <> 0
    `);
    console.log(`[SchemaFixes] added ${table}.assignedAt`);
    return true;
}

/**
 * Tickets.holdStartedAt / holdSeconds (added 2026-12-07): HOLD pauses the resolving time.
 * Tickets on HOLD when the columns are added start their pause at their last HOLD history row.
 */
async function addTicketHoldTracking() {
    const qi = db.sequelize.getQueryInterface();
    const table = tableName(db.Ticket);
    const columns = await qi.describeTable(table);
    let changed = false;
    if (!columns.holdSeconds) {
        await qi.addColumn(table, 'holdSeconds', { type: db.Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
        changed = true;
    }
    if (!columns.holdStartedAt) {
        await qi.addColumn(table, 'holdStartedAt', { type: db.Sequelize.DATE, allowNull: true, defaultValue: null });
        const history = tableName(db.TicketHistory);
        await db.sequelize.query(`
            UPDATE \`${table}\` t
            SET t.holdStartedAt = (
                SELECT MAX(h.createdAt) FROM \`${history}\` h
                WHERE h.ticketID = t.id AND h.statusID = 2
            )
            WHERE t.statusID = 2
        `);
        changed = true;
    }
    if (changed) console.log(`[SchemaFixes] added ${table}.holdStartedAt / holdSeconds`);
    return changed;
}

/** WrapUpCodes.isActive (added 2026-12-07): codes can be disabled instead of deleted. */
async function addWrapUpCodeIsActive() {
    const qi = db.sequelize.getQueryInterface();
    const table = tableName(db.WrapUpCode);
    const columns = await qi.describeTable(table);
    if (columns.isActive) return false;
    await qi.addColumn(table, 'isActive', { type: db.Sequelize.BOOLEAN, allowNull: false, defaultValue: true });
    console.log(`[SchemaFixes] added ${table}.isActive`);
    return true;
}

/** Tickets.tokenID (added 2026-12-07): token mode, the pre-printed token handed out. */
async function addTicketTokenID() {
    const qi = db.sequelize.getQueryInterface();
    const table = tableName(db.Ticket);
    const columns = await qi.describeTable(table);
    if (columns.tokenID) return false;
    await qi.addColumn(table, 'tokenID', { type: db.Sequelize.INTEGER, allowNull: true, defaultValue: null });
    console.log(`[SchemaFixes] added ${table}.tokenID`);
    return true;
}

/**
 * Ticket prefixes (added 2026-12-09, helpers/numbering.js): Services.prefix, and on each ticket
 * the prefix and the shown number (label) it was created with. Existing tickets get their
 * number as label.
 */
async function addTicketPrefixes() {
    const qi = db.sequelize.getQueryInterface();
    let changed = false;
    const services = tableName(db.Services);
    if (!(await qi.describeTable(services)).prefix) {
        await qi.addColumn(services, 'prefix', { type: db.Sequelize.STRING(3), allowNull: true, defaultValue: null });
        console.log(`[SchemaFixes] added ${services}.prefix`);
        changed = true;
    }
    const tickets = tableName(db.Ticket);
    const columns = await qi.describeTable(tickets);
    if (!columns.prefix) {
        await qi.addColumn(tickets, 'prefix', { type: db.Sequelize.STRING(3), allowNull: true, defaultValue: null });
        console.log(`[SchemaFixes] added ${tickets}.prefix`);
        changed = true;
    }
    if (!columns.label) {
        await qi.addColumn(tickets, 'label', { type: db.Sequelize.STRING(16), allowNull: true, defaultValue: null });
        await db.sequelize.query(`UPDATE \`${tickets}\` SET label = CAST(number AS CHAR) WHERE label IS NULL`);
        console.log(`[SchemaFixes] added ${tickets}.label`);
        changed = true;
    }
    return changed;
}

/**
 * Transfers (added 2026-12-10, helpers/transfer.js): Tickets.urgent (head of the queue) and
 * returnAgentID / returnServiceID (sent to another service, to come back to the agent).
 */
async function addTicketTransferFields() {
    const qi = db.sequelize.getQueryInterface();
    const table = tableName(db.Ticket);
    const columns = await qi.describeTable(table);
    let changed = false;
    if (!columns.urgent) {
        await qi.addColumn(table, 'urgent', { type: db.Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
        changed = true;
    }
    for (const name of ['returnAgentID', 'returnServiceID']) {
        if (columns[name]) continue;
        await qi.addColumn(table, name, { type: db.Sequelize.INTEGER, allowNull: true, defaultValue: null });
        changed = true;
    }
    if (changed) console.log(`[SchemaFixes] added ${table}.urgent / returnAgentID / returnServiceID`);
    return changed;
}

/** Tickets.screenId was one screen number; a call can now go to several screens ("1,3"). */
async function ticketScreensAsList() {
    const qi = db.sequelize.getQueryInterface();
    const table = tableName(db.Ticket);
    const columns = await qi.describeTable(table);
    if (!columns.screenId || /char/i.test(columns.screenId.type)) return false;
    await qi.changeColumn(table, 'screenId', { type: db.Sequelize.STRING(255), allowNull: true, defaultValue: null });
    console.log(`[SchemaFixes] ${table}.screenId is now a list of screens`);
    return true;
}

/** Counters.screenID holds a list of screens ("1,3"): make sure it is long enough. */
async function counterScreensAsList() {
    const qi = db.sequelize.getQueryInterface();
    const table = tableName(db.Counter);
    const columns = await qi.describeTable(table);
    const m = /\((\d+)\)/.exec(columns.screenID?.type || '');
    if (!columns.screenID || (/char/i.test(columns.screenID.type) && m && Number(m[1]) >= 255)) return false;
    await qi.changeColumn(table, 'screenID', { type: db.Sequelize.STRING(255), allowNull: true });
    console.log(`[SchemaFixes] ${table}.screenID now holds up to 255 characters`);
    return true;
}

async function runSchemaFixes() {
    await addAgentAllowedCounters();
    await addAgentPresence();
    await addTicketAssignedAt();
    await addTicketHoldTracking();
    await addWrapUpCodeIsActive();
    await addTicketTokenID();
    await addTicketPrefixes();
    await addTicketTransferFields();
    await ticketScreensAsList();
    await counterScreensAsList();
    await allowHistoryWithoutAgent();
    await backfillCreateHistory();
}

module.exports = { runSchemaFixes, addAgentAllowedCounters, addAgentPresence, addTicketAssignedAt, addTicketHoldTracking, addWrapUpCodeIsActive, addTicketTokenID, addTicketPrefixes, addTicketTransferFields, ticketScreensAsList, counterScreensAsList, allowHistoryWithoutAgent, backfillCreateHistory };
