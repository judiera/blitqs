module.exports = (sequelize, DataTypes) => {
    const TicketData = sequelize.define('TicketData', {
        ticketID: {
            type: DataTypes.INTEGER,
            allowNull: false
        },
        problem: {
            type: DataTypes.STRING,
            allowNull: false
        },
        solution: {
            type: DataTypes.STRING, 
            allowNull: false
        },
        otherInformation: {
            type: DataTypes.STRING
        }
    });

    return TicketData;
};
