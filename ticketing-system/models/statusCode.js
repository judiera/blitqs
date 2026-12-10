module.exports = (sequelize, DataTypes) => {
    const StatusCode = sequelize.define('StatusCode', {
        id: {
            type: DataTypes.INTEGER,
            primaryKey: true
        },
        description: {
            type: DataTypes.STRING,
            allowNull: false
        }
    });

    return StatusCode;
};
