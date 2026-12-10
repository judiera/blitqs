/**
 * SLA Helper Functions
 * Calculates SLA status and timings for tickets
 */

const NO_SLA = Object.freeze({
    hasSLA: false,
    slaID: null,
    maxWaitingTime: null,
    maxResolvingTimeRegular: null,
    maxResolvingTimePriority: null,
    waitingTimeElapsed: 0,
    resolvingTimeElapsed: 0,
    isWaitingSLABreached: false,
    isResolvingSLABreached: false,
    waitingTimeRemaining: null,
    resolvingTimeRemaining: null
});

const FINISHED_STATUSES = [4, 5]; // CLOSED, CANCELLED

const minutesBetween = (from, to) => Math.max(0, Math.floor((to - from) / 60000));

/**
 * When the ticket's agent took it, or null while it waits in the queue. Tickets assigned
 * before Tickets.assignedAt existed (and not backfilled) fall back to updatedAt.
 */
const assignmentTime = (ticket) => {
    if (!ticket.agentID || Number(ticket.statusID) === 0) return null;
    const at = ticket.assignedAt || ticket.updatedAt;
    return at ? new Date(at) : null;
};

/** Seconds spent on HOLD since the assignment: finished holds + the one still running. */
const holdSecondsUntil = (ticket, end) => {
    const finished = Number(ticket.holdSeconds) || 0;
    const running = ticket.holdStartedAt ? Math.max(0, (end - new Date(ticket.holdStartedAt)) / 1000) : 0;
    return finished + running;
};

/**
 * SLA status of a ticket. Synchronous: services and SLAs come from the in-memory store
 * (helpers/memoryStore.js), no database query.
 */
const calculateTicketSLASync = (ticket) => {
    // Loaded lazily: memoryStore requires the models, keep this helper cheap to import
    const store = require('./memoryStore');
    try {
        // If ticket has no service, can't calculate SLA
        if (!ticket.serviceID) return { ...NO_SLA };

        // SLA of the ticket's service; none when the service has no SLA
        const sla = store.slaForService(ticket.serviceID);
        if (!sla) return { ...NO_SLA };
        const now = new Date();

        // Closed / cancelled tickets stop their clocks at their last update (the closing)
        const finished = FINISHED_STATUSES.includes(Number(ticket.statusID));
        const end = finished && ticket.updatedAt ? new Date(ticket.updatedAt) : now;
        const assignedAt = assignmentTime(ticket);

        // Waiting time: creation -> assignment (or -> now / closing while not assigned)
        const createdAt = new Date(ticket.createdAt);
        const waitingTimeElapsed = minutesBetween(createdAt, assignedAt || end);

        // Resolving time: assignment -> now (or -> closing), minus the time spent on HOLD
        const resolvingTimeElapsed = assignedAt
            ? Math.max(0, Math.floor(((end - assignedAt) / 1000 - holdSecondsUntil(ticket, end)) / 60))
            : 0;

        // Determine which resolving SLA to use
        const isPriority = ticket.isPriority || false; // Assuming isPriority field exists or needs to be added
        const maxResolvingTime = isPriority ? sla.maxResolvingTimePriority : sla.maxResolvingTimeRegular;

        // Check breaches
        const isWaitingSLABreached = waitingTimeElapsed > sla.maxWaitingTime;
        const isResolvingSLABreached = Boolean(assignedAt) && resolvingTimeElapsed > maxResolvingTime;

        // Calculate remaining time
        const waitingTimeRemaining = Math.max(0, sla.maxWaitingTime - waitingTimeElapsed);
        const resolvingTimeRemaining = assignedAt ? Math.max(0, maxResolvingTime - resolvingTimeElapsed) : maxResolvingTime;

        return {
            hasSLA: true,
            slaID: sla.slaID,
            maxWaitingTime: sla.maxWaitingTime,
            maxResolvingTimeRegular: sla.maxResolvingTimeRegular,
            maxResolvingTimePriority: sla.maxResolvingTimePriority,
            waitingTimeElapsed,
            resolvingTimeElapsed,
            isWaitingSLABreached,
            isResolvingSLABreached,
            waitingTimeRemaining,
            resolvingTimeRemaining,
            isPriority,
            isAssigned: Boolean(assignedAt),
            isFinished: finished
        };
    } catch (err) {
        console.error('Error calculating SLA:', err);
        return { ...NO_SLA };
    }
};

/** Kept for existing callers: same result as calculateTicketSLASync (the db argument is unused). */
const calculateTicketSLA = async (ticket, _db) => calculateTicketSLASync(ticket);

/**
 * Get SLA status color for UI
 * @param {object} slaInfo - Result from calculateTicketSLA
 * @returns {string} - 'green', 'yellow', or 'red'
 */
const getSLAStatusColor = (slaInfo) => {
    if (!slaInfo.hasSLA) return 'gray';
    
    if (slaInfo.isWaitingSLABreached || slaInfo.isResolvingSLABreached) {
        return 'red';
    }
    
    if (slaInfo.isFinished) return 'green';

    // Warn if less than 20% of the running clock is left
    if (slaInfo.isAssigned) {
        const max = slaInfo.isPriority ? slaInfo.maxResolvingTimePriority : slaInfo.maxResolvingTimeRegular;
        if (slaInfo.resolvingTimeRemaining < max * 0.2) return 'yellow';
    } else if (slaInfo.waitingTimeRemaining < slaInfo.maxWaitingTime * 0.2) {
        return 'yellow';
    }
    
    return 'green';
};

/**
 * Get SLA status text for UI
 * @param {object} slaInfo - Result from calculateTicketSLA
 * @returns {string} - Human readable status
 */
const getSLAStatusText = (slaInfo) => {
    if (!slaInfo.hasSLA) return 'No SLA';
    
    if (slaInfo.isWaitingSLABreached) {
        return `⚠️ WAITING SLA BREACHED (+${slaInfo.waitingTimeElapsed - slaInfo.maxWaitingTime}m)`;
    }
    
    if (slaInfo.isResolvingSLABreached) {
        return `❌ RESOLVING SLA BREACHED (+${slaInfo.resolvingTimeElapsed - (slaInfo.isPriority ? slaInfo.maxResolvingTimePriority : slaInfo.maxResolvingTimeRegular)}m)`;
    }
    
    if (slaInfo.isFinished) {
        return '✅ SLA met';
    }

    return slaInfo.isAssigned
        ? `📋 Resolving: ${slaInfo.resolvingTimeRemaining}m remaining`
        : `⏱️ Waiting: ${slaInfo.waitingTimeRemaining}m remaining`;
};

module.exports = {
    calculateTicketSLA,
    calculateTicketSLASync,
    getSLAStatusColor,
    getSLAStatusText
};
