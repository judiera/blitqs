const bcrypt = require('bcryptjs');

module.exports = (sequelize, DataTypes) => {
    const Agent = sequelize.define('Agent', {
        agentID: {
            type: DataTypes.INTEGER,
            primaryKey: true,
            autoIncrement: true
        },
        agentName: {
            type: DataTypes.STRING,
            allowNull: false
        },
        counterID: {
            type: DataTypes.INTEGER,
            allowNull: true,
            references: {
                model: 'Counters',
                key: 'id'
            }
        },
        agentCounter: {
            type: DataTypes.STRING,
            allowNull: false
        },
        password: {
            type: DataTypes.STRING,
            allowNull: false
        },
        serviceCodeList: {
            type: DataTypes.TEXT,
            allowNull: false,
            get() {
                const rawValue = this.getDataValue('serviceCodeList');
                return rawValue ? JSON.parse(rawValue) : [];
            },
            set(value) {
                this.setDataValue('serviceCodeList', JSON.stringify(value));
            }
        },
        priorityServiceCodeList: {
            type: DataTypes.TEXT,
            allowNull: false,
            get() {
                const rawValue = this.getDataValue('priorityServiceCodeList');
                return rawValue ? JSON.parse(rawValue) : [];
            },
            set(value) {
                this.setDataValue('priorityServiceCodeList', JSON.stringify(value));
            }
        },
        // Presence chosen by the agent (helpers/presence.js): active | break | away
        presenceStatus: {
            type: DataTypes.STRING(10),
            allowNull: false,
            defaultValue: 'active'
        },
        presenceUntil: {
            type: DataTypes.DATE,
            allowNull: true,
            defaultValue: null
        },
        presenceNote: {
            type: DataTypes.STRING(120),
            allowNull: true,
            defaultValue: null
        },
        presenceChangedAt: {
            type: DataTypes.DATE,
            allowNull: true,
            defaultValue: null
        },
        // Counters this agent may work at: null = all counters, else a JSON list of counter ids
        allowedCounters: {
            type: DataTypes.TEXT,
            allowNull: true,
            defaultValue: null,
            get() {
                const raw = this.getDataValue('allowedCounters');
                if (raw === null || raw === undefined || raw === '') return null;
                try {
                    const list = JSON.parse(raw);
                    return Array.isArray(list) ? list.map(Number).filter(Number.isInteger) : null;
                } catch {
                    return null;
                }
            },
            set(value) {
                this.setDataValue('allowedCounters', Array.isArray(value) ? JSON.stringify(value) : null);
            }
        },
        treatPriorityAsRegular: {
            type: DataTypes.STRING,
            allowNull: false,
            defaultValue: 'no'
        },
        screenID: {
            type: DataTypes.INTEGER,
            allowNull: false, 
            defaultValue: 0
        },
        roleId: {
            type: DataTypes.INTEGER,
            allowNull: true,
            references: {
                model: 'roles',
                key: 'roleID'
            }
        },
        role: {
            type: DataTypes.ENUM('admin', 'agent'),
            allowNull: false,
            defaultValue: 'agent'
        }
    });

    Agent.beforeCreate(async (agent) => {
        if (agent.password) {
            const salt = await bcrypt.genSalt(10);
            agent.password = await bcrypt.hash(agent.password, salt);
        }
    });

    return Agent;
};
