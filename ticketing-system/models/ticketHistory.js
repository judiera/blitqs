module.exports = (sequelize, DataTypes) => {
    const TicketHistory = sequelize.define('TicketHistory', {
        ticketID: {
            type: DataTypes.INTEGER,
            allowNull: false
        },
        statusID: {
            type: DataTypes.INTEGER,
            allowNull: false
        },
        // Empty while no agent has the ticket (CREATE, REQUEUE, SHOWED of an unassigned ticket)
        agentID: {
            type: DataTypes.INTEGER,
            allowNull: true
        },
        newServiceID: {
            type: DataTypes.INTEGER,
        }, 
        message:{
            type: DataTypes.STRING
        },
    });

    return TicketHistory;
};
