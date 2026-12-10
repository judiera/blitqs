/**
 * Pre-printed tokens (token mode, site preference queueMode = 'token'): instead of printing a
 * ticket, the reception agent hands out a physical token and types its number at the kiosk.
 * The ticket takes the token's number. See helpers/tokens.js.
 */
module.exports = (sequelize, DataTypes) => {
    const Token = sequelize.define('Token', {
        id: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true
        },
        // Number printed on the token, shown and announced when the ticket is called
        number: {
            type: DataTypes.INTEGER,
            allowNull: false,
            unique: true
        },
        // Lost or damaged tokens are disabled: the kiosk refuses them
        isActive: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: true
        },
        note: {
            type: DataTypes.STRING(255),
            allowNull: true,
            defaultValue: null
        }
    });

    return Token;
};
