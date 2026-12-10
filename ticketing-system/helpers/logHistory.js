const db = require('../models');
const TicketHistory = db.TicketHistory;

const logHistory = async (ticketID, statusID, agentID, newServiceID = null, message) => {
    console.log("creating log for : " + ticketID)
    try {
        await TicketHistory.create({
            ticketID,
            statusID,
            agentID,
            newServiceID, message,
        });
    } catch (err) {
        console.error('Error logging ticket history:', err);
    }
};

module.exports = logHistory;