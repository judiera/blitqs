// Free-text comments on a ticket (agent notes, admin remarks). Table created by sync().
module.exports = (sequelize, DataTypes) => {
    const TicketComment = sequelize.define('TicketComment', {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true
        },
        ticketID: {
            type: DataTypes.INTEGER,
            allowNull: false
        },
        // Author; null when written by a client without an agent token
        agentID: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: null
        },
        text: {
            type: DataTypes.TEXT,
            allowNull: false
        }
    }, {
        indexes: [{ fields: ['ticketID'] }]
    });
    return TicketComment;
};
