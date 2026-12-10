const { Sequelize } = require('sequelize');
const { db: dbConfig } = require('../config');

const sequelize = new Sequelize(dbConfig.name, dbConfig.user, dbConfig.password, {
    host: dbConfig.host,
    dialect: 'mysql',
    port: dbConfig.port,
    // Connection pooling configuration
    pool: {
        max: 10,              // Maximum number of connections
        min: 2,               // Minimum number of connections
        acquire: 30000,       // Maximum time (ms) to try getting a connection
        idle: 10000,          // Maximum time (ms) a connection can be idle
        evict: 1000          // Time interval (ms) to run eviction to remove idle connections
    },
    // Query logging - disable in production for better performance
    logging: process.env.NODE_ENV === 'production' ? false : console.log,
    // Performance optimization
    benchmark: true,
    dialectOptions: {
        connectTimeout: 60000, // Connection timeout
        // MySQL 8 accounts (caching_sha2_password) send the password encrypted with the server's RSA key, or over
        // TLS. Fetching that key is only safe when nothing sits between us and the server: allow it on this PC.
        allowPublicKeyRetrieval: dbConfig.isLocal,
        ...(dbConfig.ssl ? { ssl: { rejectUnauthorized: dbConfig.sslVerify } } : {}),
    }
});

const db = {};
db.Sequelize = Sequelize;
db.sequelize = sequelize;

db.Ticket = require('./ticket')(sequelize, Sequelize);
db.TicketHistory = require('./ticketHistory')(sequelize, Sequelize);
db.TicketData = require('./ticketData')(sequelize, Sequelize);
db.TicketComment = require('./ticketComment')(sequelize, Sequelize);
db.TicketWrapUpCode = require('./ticketWrapUpCode')(sequelize, Sequelize);
db.Services = require('./services')(sequelize, Sequelize);
db.Agent = require('./agent')(sequelize, Sequelize);
db.Counter = require('./counter')(sequelize, Sequelize);
db.Role = require('./role')(sequelize, Sequelize);
db.StatusCode = require('./statusCode')(sequelize, Sequelize);
db.WrapUpCode = require('./wrapUpCode')(sequelize, Sequelize);
db.SitePreference = require('./sitePreference')(sequelize, Sequelize);
db.SLA = require('./sla')(sequelize, Sequelize);
db.DisplayConfig = require('./displayConfig')(sequelize, Sequelize);
db.BreakingNews = require('./breakingNews')(sequelize, Sequelize);
db.EmergencyInfo = require('./emergencyInfo')(sequelize, Sequelize);
db.Token = require('./token')(sequelize, Sequelize);

// Associations defined via model associate() hooks below


// SMS notification (phone number typed at the kiosk): removed with its ticket

db.Ticket.hasMany(db.TicketHistory, { foreignKey: 'ticketID' });
db.TicketHistory.belongsTo(db.Ticket, { foreignKey: 'ticketID' });

db.Ticket.hasMany(db.TicketData, { foreignKey: 'ticketID' });
db.TicketData.belongsTo(db.Ticket, { foreignKey: 'ticketID' });

db.Ticket.hasMany(db.TicketComment, { foreignKey: 'ticketID', as: 'comments' });
db.TicketComment.belongsTo(db.Ticket, { foreignKey: 'ticketID' });

db.Ticket.belongsToMany(db.WrapUpCode, { 
    through: db.TicketWrapUpCode, 
    foreignKey: 'ticketID',
    otherKey: 'wrapUpCodeID',
    as: 'wrapUpCodes'
});
db.WrapUpCode.belongsToMany(db.Ticket, { 
    through: db.TicketWrapUpCode, 
    foreignKey: 'wrapUpCodeID',
    otherKey: 'ticketID',
    as: 'tickets'
});

// Ticket relationships for eager loading
db.Ticket.belongsTo(db.Services, { foreignKey: 'serviceID', as: 'service' });
db.Ticket.belongsTo(db.Agent, { foreignKey: 'agentID', as: 'agent' });
db.Services.hasMany(db.Ticket, { foreignKey: 'serviceID' });
db.Agent.hasMany(db.Ticket, { foreignKey: 'agentID' });

db.Services.hasMany(db.Services, { foreignKey: 'parent' });

// Counter relationships
db.Counter.hasMany(db.Agent, { foreignKey: 'counterID' });
db.Agent.belongsTo(db.Counter, { foreignKey: 'counterID', as: 'counter' });

// Call associate functions for relationships
Object.keys(db).forEach(modelName => {
    if (db[modelName].associate) {
        db[modelName].associate(db);
    }
});

module.exports = db;

