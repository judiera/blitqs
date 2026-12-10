module.exports = (sequelize, DataTypes) => {
    const WrapUpCode = sequelize.define('WrapUpCode', {
        id: {
            type: DataTypes.INTEGER,
            primaryKey: true
        },
        N1: {
            type: DataTypes.STRING,
            allowNull: false
        },
        N2: {
            type: DataTypes.STRING,
            allowNull: false
        },
        N3: {
            type: DataTypes.STRING,
            allowNull: false
        },
        // Disabled codes are hidden from agents but stay on the tickets that used them
        isActive: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: true
        }
    });

    return WrapUpCode;
};
