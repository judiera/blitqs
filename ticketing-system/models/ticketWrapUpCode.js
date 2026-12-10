module.exports = (sequelize, DataTypes) => {
    const TicketWrapUpCode = sequelize.define('TicketWrapUpCode', {
        id: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true
        },
        ticketID: {
            type: DataTypes.INTEGER,
            allowNull: false,
            comment: 'Reference to the ticket'
        },
        wrapUpCodeID: {
            type: DataTypes.INTEGER,
            allowNull: false,
            comment: 'Reference to the wrap-up code'
        },
        createdAt: {
            type: DataTypes.DATE,
            defaultValue: DataTypes.NOW,
            comment: 'When the wrap-up code was applied to the ticket'
        }
    }, {
        timestamps: false, // Disable auto-timestamps; only keep createdAt
        indexes: [
            {
                unique: true,
                fields: ['ticketID', 'wrapUpCodeID']
            }
        ]
    });

    return TicketWrapUpCode;
};
