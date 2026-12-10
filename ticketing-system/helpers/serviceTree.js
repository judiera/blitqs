/**
 * Small helpers on the services tree, shared by routes/services.js, the CSV import
 * (helpers/importServices.js) and service templates (helpers/serviceTemplates.js).
 *
 * picturePath: '' (automatic icon), 'icon:<name>' (built-in icon), '/gallery/<file>' or an http(s) URL.
 * hasChild ('yes' / 'no') is derived from the data: call syncHasChild after any change of parents.
 */
const db = require('../models');
const store = require('./memoryStore');

const PICTURE_PATH_RE = /^(icon:[a-z][a-z0-9-]{0,30}|\/gallery\/[\w.-]{1,200}|https?:\/\/\S{1,450})$/i;

/** Normalises picturePath; returns undefined if invalid. */
const cleanPicturePath = (value) => {
    const v = (value ?? '').toString().trim();
    if (!v) return null;
    return PICTURE_PATH_RE.test(v) ? v : undefined;
};

const sameCode = (a, b) => a !== null && a !== undefined && a !== '' && Number(a) === Number(b);

/** Recompute hasChild ('yes'/'no') for the given service codes (writes only when it changed). */
async function syncHasChild(codes) {
    const unique = [...new Set(codes.filter(c => c !== null && c !== undefined && c !== ''))].map(Number);
    for (const code of unique) {
        const service = store.services.get(code);
        if (!service) continue;
        const hasChild = store.services.find(s => sameCode(s.parent, code)) ? 'yes' : 'no';
        if (service.hasChild !== hasChild) {
            await db.Services.update({ hasChild }, { where: { serviceCode: code } });
        }
    }
}

const OPEN_STATUSES = [0, 1, 2, 3]; // NEW, ASSIGNED, HOLD, TRANSFERRED

/** Tickets still waiting or being served, for the given service codes (all services when omitted). */
function openTicketCount(codes) {
    const wanted = codes ? new Set(codes.map(Number)) : null;
    return store.tickets.count(t => OPEN_STATUSES.includes(Number(t.statusID)) && (!wanted || wanted.has(Number(t.serviceID))));
}

/**
 * Deletes services (`codes`, or all of them when omitted) and keeps past tickets.
 * Databases created by recent versions have a foreign key tickets.serviceID -> services: with it,
 * a service used by any ticket could never be deleted. Checks are turned off for this delete only,
 * so tickets keep the id of their deleted service (reports show "#id (deleted)"), as with the
 * configuration import (helpers/dataTools/archive.js). Callers check open tickets first.
 */
async function destroyServices(codes) {
    const where = codes ? { serviceCode: codes.map(Number) } : {};
    await db.sequelize.transaction(async (transaction) => {
        await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0', { transaction });
        try {
            await db.Services.destroy({ where, transaction });
        } finally {
            await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 1', { transaction });
        }
    });
    await store.services.refresh(); // the hook refreshes after commit without waiting: wait here
}

/** Removes service codes from every agent's regular and priority lists (all codes when omitted). */
async function removeFromAgents(codes) {
    const gone = codes ? new Set(codes.map(Number)) : null;
    const keep = (list) => (list || []).filter(c => gone && !gone.has(Number(c)));
    for (const a of store.agents.all()) {
        const regular = keep(a.serviceCodeList);
        const priority = keep(a.priorityServiceCodeList);
        if (regular.length === (a.serviceCodeList || []).length && priority.length === (a.priorityServiceCodeList || []).length) continue;
        const agent = await db.Agent.findByPk(a.agentID);
        if (!agent) continue;
        agent.serviceCodeList = regular;
        agent.priorityServiceCodeList = priority;
        await agent.save();
    }
}

module.exports = { PICTURE_PATH_RE, OPEN_STATUSES, cleanPicturePath, sameCode, syncHasChild, openTicketCount, destroyServices, removeFromAgents };
