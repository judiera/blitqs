module.exports = (sequelize, DataTypes) => {
    const Services = sequelize.define('Services', {
        serviceCode: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true,
            allowNull: false
        },
        // Multilingual titles
        title_fr: {
            type: DataTypes.STRING,
            allowNull: true
        },
        title_mg: {
            type: DataTypes.STRING,
            allowNull: true
        },
        title_en: {
            type: DataTypes.STRING,
            allowNull: true
        },
        // Multilingual descriptions
        description_fr: {
            type: DataTypes.TEXT,
            allowNull: true
        },
        description_mg: {
            type: DataTypes.TEXT,
            allowNull: true
        },
        description_en: {
            type: DataTypes.TEXT,
            allowNull: true
        },
        // Legacy/general description (kept for backward compatibility)
        description: {
            type: DataTypes.STRING,
            allowNull: false
        },
        parent: {
            type: DataTypes.INTEGER,
            allowNull: true
        },
        hasChild: {
            type: DataTypes.STRING,
            defaultValue: 'no'
        },
        slaID: {
            type: DataTypes.INTEGER,
            allowNull: true,
            comment: 'Foreign key to SLA table'
        },
        // Picture/Image for grid display
        picturePath: {
            type: DataTypes.STRING,
            allowNull: true,
            comment: 'URL or path to service picture for Netflix-style display'
        },
        pictureColor: {
            type: DataTypes.STRING,
            allowNull: true,
            defaultValue: '#4caf50',
            comment: 'Fallback color (hex) for service card background'
        },
        // Ticket number prefix: 1 to 3 letters (A–Z), null = none (helpers/numbering.js)
        prefix: {
            type: DataTypes.STRING(3),
            allowNull: true,
            defaultValue: null
        },
        displayType: {
            type: DataTypes.ENUM('list', 'grid'),
            allowNull: true,
            defaultValue: 'list',
            comment: 'Display layout type for service menu'
        }
    }, {
        tableName: 'services',
        timestamps: false
    });

    Services.associate = (models) => {
        Services.belongsTo(models.Services, { 
            as: 'parentService', 
            foreignKey: 'parent' 
        });
        Services.hasMany(models.Services, { 
            as: 'children', 
            foreignKey: 'parent' 
        });
        Services.belongsTo(models.SLA, {
            foreignKey: 'slaID',
            as: 'sla'
        });
    };

    return Services;
};
