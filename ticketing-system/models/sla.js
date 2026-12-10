module.exports = (sequelize, DataTypes) => {
    const SLA = sequelize.define('SLA', {
        slaID: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true
        },
        slaName: {
            type: DataTypes.STRING,
            allowNull: false,
            unique: true,
            comment: 'SLA profile name (e.g., Standard, Premium, VIP)'
        },
        maxWaitingTime: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 15,
            comment: 'Max waiting time in minutes (ticket creation to assignment)'
        },
        maxResolvingTimeRegular: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 30,
            comment: 'Max resolving time in minutes for regular tickets'
        },
        maxResolvingTimePriority: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 20,
            comment: 'Max resolving time in minutes for priority tickets'
        }
    }, {
        tableName: 'slas',
        timestamps: false
    });

    return SLA;
};
