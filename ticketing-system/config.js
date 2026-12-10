// Central configuration. Values come from ticketing-system/.env (see .env.example), or, in an
// installed copy, from <BLITQS_DATA_DIR>/config/server.env. BLITQS_DATA_DIR (e.g. C:\ProgramData\BlitQS) also
// holds the files users upload, so updating the program folder never touches site data.
const path = require('path');

const dataDir = process.env.BLITQS_DATA_DIR ? path.resolve(process.env.BLITQS_DATA_DIR) : null;
const envFile = dataDir ? path.join(dataDir, 'config', 'server.env') : path.join(__dirname, '.env');
require('dotenv').config({ path: envFile });

/** Folder for uploaded files: <data dir>/<name> when installed, else ticketing-system/<name>. */
const dataPath = (name) => (dataDir ? path.join(dataDir, name) : path.join(__dirname, name));

/*
 * Demo mode (start page → "Demo"): the server runs on a separate database, <DB_NAME>_demo, filled with a
 * demo agency and live activity. The choice is kept in this file, so it survives restarts; switching
 * rewrites it and restarts the server (helpers/demo.js).
 */
const demoFlagFile = dataDir ? path.join(dataDir, 'config', 'demo-mode.json') : path.join(__dirname, 'demo-mode.json');
/*
 * Stress-test mode (BLITQS_STRESS_TEST=1, set by the BlitQS Stress Test app, stress_test/): the server runs
 * on its own database <DB_NAME>_stresstest, dropped and created again at every start, so a test never
 * touches real data. Demo mode is off in this mode.
 */
const stressTest = /^(1|true|yes)$/i.test(process.env.BLITQS_STRESS_TEST || '');
const demoEnabled = !stressTest && (() => {
    try {
        return JSON.parse(require('fs').readFileSync(demoFlagFile, 'utf8')).enabled === true;
    } catch {
        return false;
    }
})();
const baseDbName = process.env.DB_NAME || 'qmsv2';

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
    console.error(`FATAL: JWT_SECRET is missing or shorter than 32 characters. Set it in ${envFile} (see .env.example).`);
    process.exit(1);
}

module.exports = {
    dataDir,
    envFile,
    paths: {
        media: dataPath('media'),
        gallery: dataPath('gallery'),
        branding: dataPath('branding'),
        backups: dataPath('backups'), // automatic backups before a reset (helpers/dataTools/archive.js)
    },
    port: parseInt(process.env.PORT, 10) || 3000,
    demo: { enabled: demoEnabled, flagFile: demoFlagFile },
    stressTest,
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1h',
    db: {
        name: stressTest ? `${baseDbName}_stresstest` : demoEnabled ? `${baseDbName}_demo` : baseDbName,
        baseName: baseDbName,
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        host: process.env.DB_HOST || 'localhost',
        port: parseInt(process.env.DB_PORT, 10) || 3307,
        // Server on this PC (see models/index.js)
        isLocal: /^(localhost|127\.0\.0\.1|::1)$/i.test(process.env.DB_HOST || 'localhost'),
        // TLS to the database: needed for a remote MySQL 8 server. DB_SSL_VERIFY=false accepts a self-signed certificate.
        ssl: /^(1|true|yes)$/i.test(process.env.DB_SSL || ''),
        sslVerify: !/^(0|false|no)$/i.test(process.env.DB_SSL_VERIFY || ''),
    },
    // Production mode: the backend also serves the compiled admin, kiosk and screen apps.
    webApps: {
        enabled: /^(1|true|yes)$/i.test(process.env.SERVE_APPS || ''),
        appsDir: process.env.APPS_DIR || null,
        ports: {
            admin: parseInt(process.env.ADMIN_PORT, 10) || 3001,
            kiosk: parseInt(process.env.KIOSK_PORT, 10) || 3003,
            screen: parseInt(process.env.SCREEN_PORT, 10) || 3004,
        },
    },
};
