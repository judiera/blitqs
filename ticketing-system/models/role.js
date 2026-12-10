module.exports = (sequelize, DataTypes) => {
    const Role = sequelize.define('Role', {
        roleID: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true
        },
        name: {
            type: DataTypes.STRING,
            allowNull: false,
            unique: true
        },
        description: {
            type: DataTypes.STRING,
            allowNull: true
        }
    }, {
        tableName: 'roles'
    });

    Role.associate = (models) => {
        Role.hasMany(models.Agent, { foreignKey: 'roleId', as: 'agents' });
        models.Agent.belongsTo(Role, { foreignKey: 'roleId', as: 'roleRef' });
    };

    return Role;
};
