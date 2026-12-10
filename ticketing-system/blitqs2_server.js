const express = require('express');
const db = require('./models');
const ticketRoutes = require('./routes/tickets');
const ticketWrapUpCodeRoutes = require('./routes/ticketWrapUpCodes');
const servicesRoutes = require('./routes/services');
const agentsRoutes = require('./routes/agents');
const authRoutes = require('./routes/auth');
const statusCodeRoutes = require('./routes/statusCodes');
const sitePreferencesRoutes = require('./routes/sitePreferences'); // new
const wrapUpCodesRoutes = require('./routes/wrapUpCodes');
const slaRoutes = require('./routes/slas');
const displayScreenRoutes = require('./routes/displayScreens'); // NEW: Public display routes
const breakingNewsRoutes = require('./routes/breakingNews');
const emergencyInfoRoutes = require('./routes/emergencyInfo');
const { seedDatabase } = require('./seedDatabase');
const store = require('./helpers/memoryStore'); // in-memory mirror of the DB (registers model hooks)
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const bodyParser = require('body-parser');

const config = require('./config'); // loads .env; exits if JWT_SECRET is missing
const app = express();
const port = config.port;

app.use(cors());
app.use(express.json({ limit: '5mb' })); // screen layouts can exceed the 100 KB default
app.use(bodyParser.json());

// API reads are served from memory: wait (briefly) for the initial load after startup.
// /system and /display/health stay available while the database is unreachable.
app.use(async (req, res, next) => {
    if (store.isReady() || req.path.startsWith('/system') || req.path === '/display/health'
        || req.path.startsWith('/media/') || req.path.startsWith('/gallery/') || req.path.startsWith('/branding/')
        || req.path.startsWith('/docs/') || req.path.startsWith('/version')) {
        return next();
    }
    if (await store.waitReady(15000)) return next();
    res.status(503).json({ error: 'Server is starting (database not loaded yet), retry shortly' });
});

// Name, version and build number of this server (public: every app shows it), and the changelog
const { buildInfo, changelogPath } = require('./helpers/buildInfo');
app.get('/version', (req, res) => res.json(buildInfo()));
app.get('/version/changelog', (req, res) => {
    const file = changelogPath();
    if (!file) return res.status(404).json({ error: 'No changelog in this installation' });
    res.type('text/markdown; charset=utf-8').send(fs.readFileSync(file, 'utf8'));
});

// Edition and optional modules (helpers/modules.js). The Pro folder, when present, checks its
// licence key and adds its routes here (SMS, agent presence, reports...). GET /modules is public:
// the apps show or hide their Pro parts with it.
const modules = require('./helpers/modules');
modules.load(app);
app.get('/modules', (req, res) => res.json(modules.info()));

// PUBLIC Routes (NO AUTH REQUIRED) - Display screens
app.use('/display', displayScreenRoutes);

// Import routes
app.use('/tickets', ticketRoutes);
app.use('/tickets', ticketWrapUpCodeRoutes);
app.use('/services', servicesRoutes);
app.use('/service-templates', require('./routes/serviceTemplates')); // ready-made service lists per company type
app.use('/agents', agentsRoutes);
app.use('/counters', require('./routes/counters'));
app.use('/auth', authRoutes);
app.use('/statusCodes', statusCodeRoutes);
app.use('/sitepreferences', sitePreferencesRoutes);
app.use('/breakingNews', breakingNewsRoutes);
app.use('/emergencyInfo', emergencyInfoRoutes);
app.use('/wrapUpCodes', wrapUpCodesRoutes);
app.use('/slas', slaRoutes);
app.use('/tokens', require('./routes/tokens'));
const mediaRoutes = require('./routes/media');
app.use('/media-api', mediaRoutes);
const displayConfigRoutes = require('./routes/displayConfigs');
app.use('/display-configs', displayConfigRoutes);
const systemRoutes = require('./routes/system');
app.use('/system', systemRoutes);
const messagesRoutes = require('./routes/messages');
app.use('/messages', messagesRoutes);
app.use('/data-tools', require('./routes/dataTools')); // data export, configuration, backups (reports and resets: Pro)
// Serve media statics from /media folder
const mediaDir = config.paths.media;
app.use('/media', express.static(mediaDir));

// Serve gallery statics from /gallery folder
const galleryDir = config.paths.gallery;
app.use('/gallery', express.static(galleryDir));

// Company logos uploaded from Preferences (POST /branding/logo)
const brandingRoutes = require('./routes/branding');
app.use('/branding', express.static(brandingRoutes.BRANDING_DIR, brandingRoutes.staticOptions));
app.use('/branding', brandingRoutes);

// User manual and white paper (admin menu "About"): <install>/manual in the installed copy, Manuals/ in the repo
const docsDir = [path.join(__dirname, '..', 'manual'), path.join(__dirname, '..', 'Manuals')].find(d => fs.existsSync(d));
if (docsDir) {
    // Only the pages and their pictures (the repo folder also holds working notes)
    app.use('/docs', (req, res, next) => (/^\/([\w-]+\.html|img\/[\w-]+\.(jpg|png|svg))$/.test(req.path) ? next() : res.sendStatus(404)),
        express.static(docsDir, { index: false }));
}

// Production mode (SERVE_APPS=1): the compiled admin, kiosk and screen apps on their own ports
if (config.webApps.enabled) {
    require('./helpers/webApps').startWebApps(config.webApps);
}

// Sync Database and seed
// Note: Using force: false instead of alter: true to prevent duplicate index creation
// Demo mode: separate database <DB_NAME>_demo, created and filled on first use (helpers/demo.js)
// Stress-test mode (BLITQS_STRESS_TEST=1, BlitQS Stress Test app): own database, emptied at every start
const demoReady = config.stressTest
    ? require('./helpers/demo').recreateStressTestDatabase().then(() => console.log(`[stress test] STRESS-TEST MODE: fresh database ${config.db.name}`))
    : config.demo.enabled
    ? require('./helpers/demo').ensureDemoDatabase().then(() => console.log(`[demo] DEMO MODE: database ${config.db.name}`))
    : Promise.resolve();

demoReady.then(() => db.sequelize.sync({ force: false })).then(async () => {
    console.log("Database synced");
    if (config.demo.enabled) {
        const demoData = require('./helpers/demoData');
        if (await demoData.isEmpty()) {
            console.log('[demo] Generating the demo agency and 6 months of history...');
            await demoData.generate();
        }
    }
    try {
        await seedDatabase();
        console.log("DB seeded");
    } catch (err) {
        console.error("Seeding failed:", err);
    }
    try {
        await require('./helpers/schemaFixes').runSchemaFixes();
    } catch (err) {
        console.error("Schema fixes failed:", err);
    }
    try {
        await servicesRoutes.syncAllHasChild();
    } catch (err) {
        console.error("Service folder sync failed:", err);
    }
    await store.init();
    modules.start();
    if (config.demo.enabled) require('./helpers/demoSimulator').start(ticketRoutes.ticketActions);
}).catch(err => {
    console.error("Error syncing database:", err);
    if (config.demo.enabled) {
        // The demo database is unusable: go back to the real one rather than a server without data
        console.error('[demo] Demo database unavailable: switching demo mode off');
        require('./helpers/demo').setDemoMode(false).catch(() => process.exit(75));
        return;
    }
    // Still try to serve from the existing schema (retries until MySQL answers)
    store.init();
});

// Auto-cleanup: Mark shown tickets as displayed after timeout.
// Scans memory; the database is only touched when a ticket actually has to be updated.
const autoMarkShownTickets = async () => {
    if (!store.isReady()) return;
    try {
        // Display timeout from preferences (default 20 seconds)
        const timeoutSeconds = parseInt(store.preference('screen_display_timeout'), 10) || 20;
        const cutoffTime = new Date(Date.now() - timeoutSeconds * 1000);

        // Tickets that have been showing for longer than timeout
        const expiredTickets = store.tickets.filter(t =>
            t.showingLabel === 1 && t.showTime && new Date(t.showTime) <= cutoffTime);

        // Update them to showingLabel = 2
        for (const row of expiredTickets) {
            const ticket = await store.tickets.instance(row.id);
            if (!ticket) continue;
            ticket.showingLabel = 2;
            await ticket.save();
            console.log(`Auto-marked ticket ${ticket.id} as shown (exceeded ${timeoutSeconds}s)`);
        }
    } catch (err) {
        console.error('Error in auto-cleanup:', err);
    }
};

// Run cleanup every 5 seconds
setInterval(autoMarkShownTickets, 5000);

app.listen(port, '0.0.0.0', () => {
    console.log(`${buildInfo().label} (${buildInfo().commit || 'no commit'}): API listening on port ${port} (http://localhost:${port}, or this PC's address on the LAN)`);
});