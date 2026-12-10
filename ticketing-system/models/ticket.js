module.exports = (sequelize, DataTypes) => {
    const Ticket = sequelize.define('Ticket', {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true
        },
        // Set by createTicketNow (routes/tickets.js), see helpers/numbering.js: highest number
        // since midnight + 1 (in the ticket's prefix sequence when numbering per prefix)
        number: {
            type: DataTypes.INTEGER,
            allowNull: false
        },
        // Service prefix when the ticket was created ("A"), null = none
        prefix: {
            type: DataTypes.STRING(3),
            allowNull: true,
            defaultValue: null
        },
        // Number shown, printed and announced: prefix + number ("A12"). Fall back to `number`
        // when null.
        label: {
            type: DataTypes.STRING(16),
            allowNull: true,
            defaultValue: null
        },
        statusID: {
            type: DataTypes.INTEGER,
            defaultValue: 0
        },
        serviceID: {
            type: DataTypes.INTEGER,
            allowNull: false
        },
        agentID: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: null
        },
        counterName: {
            type: DataTypes.STRING,
            allowNull: true
        },
        showingLabel: {
            type: DataTypes.INTEGER,
            defaultValue: 0
        },
        // When the current agent took the ticket: end of waiting time, start of resolving time.
        // Cleared when the ticket goes back to the queue.
        assignedAt: {
            type: DataTypes.DATE,
            allowNull: true,
            defaultValue: null
        },
        // HOLD pauses the resolving time (SLA). holdStartedAt: start of the current hold;
        // holdSeconds: hold time already finished since assignedAt. Kept by the hook below.
        holdStartedAt: {
            type: DataTypes.DATE,
            allowNull: true,
            defaultValue: null
        },
        holdSeconds: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0
        },
        showTime: {
            type: DataTypes.DATE,
            allowNull: true,
            comment: 'Timestamp when showingLabel was set to 1 (displayed on screen)'
        },
        // Screens the call is shown on: "1,3" (the screens of the counter); null = all screens
        screenId: {
            type: DataTypes.STRING(255),
            allowNull: true,
            defaultValue: null
        },
        isPriority: {
            type: DataTypes.BOOLEAN,
            defaultValue: false,
            comment: 'Whether this ticket is priority (true) or regular (false)'
        },
        // Token mode: the pre-printed token handed out (number = the token's number). NULL for printed tickets.
        tokenID: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: null
        },
        // Transfers (helpers/transfer.js). urgent: served before the other waiting tickets (a NEW
        // ticket heads its service's queue; a TRANSFERRED one is the agent's next customer).
        // Cleared when an agent takes the ticket.
        urgent: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false
        },
        // Sent to another service "to come back": the agent who wants the customer back, and
        // the service to requeue in when that agent is not connected. Cleared on return.
        returnAgentID: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: null
        },
        returnServiceID: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: null
        }
    });

    /*
     * Hold bookkeeping on every save, whatever the route: entering HOLD starts a pause,
     * leaving it adds the pause to holdSeconds. When assignedAt changes (first taken, or back
     * to the queue) a new resolving time starts, so earlier holds no longer count.
     */
    const HOLD = 2;
    Ticket.addHook('beforeSave', 'trackHold', (ticket) => {
        const assignmentChanged = ticket.changed('assignedAt');
        if (!assignmentChanged && !ticket.changed('statusID')) return;
        const now = new Date();
        if (assignmentChanged) {
            ticket.holdSeconds = 0;
            ticket.holdStartedAt = null;
        }
        const onHold = Number(ticket.statusID) === HOLD;
        if (!onHold && ticket.holdStartedAt) {
            const paused = Math.max(0, Math.round((now - new Date(ticket.holdStartedAt)) / 1000));
            ticket.holdSeconds = (Number(ticket.holdSeconds) || 0) + paused;
            ticket.holdStartedAt = null;
        } else if (onHold && !ticket.holdStartedAt) {
            ticket.holdStartedAt = now;
        }
    });

    return Ticket;
};
