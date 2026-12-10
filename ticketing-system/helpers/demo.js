/*
 * Demo mode: the server runs on <DB_NAME>_demo, a separate database filled with a demo agency
 * (helpers/demoData.js) and live activity (helpers/demoSimulator.js). The real database is never touched.
 *
 * Switching (POST /system/demo) writes config.demo.flagFile and stops the process; the supervisor (Windows
 * service "BlitQS Server" or BlitQS Tray) starts it again on the other database. A server started by hand
 * with `npm start` has to be started again by hand.
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../config');

const demoDbName = () => `${config.db.baseName}_demo`;

/** Connection to the database server itself (no database selected), with the server's own options. */
function serverConnection() {
    const c = config.db;
    return mysql.createConnection({
        host: c.host, port: c.port, user: c.user, password: c.password,
        connectTimeout: 10000,
        allowPublicKeyRetrieval: c.isLocal,
        ...(c.ssl ? { ssl: { rejectUnauthorized: c.sslVerify } } : {}),
    });
}

/** Creates the demo database if needed (reset: drops it first, so it is generated again). */
async function ensureDemoDatabase({ reset = false } = {}) {
    const conn = await serverConnection();
    try {
        const name = demoDbName().replace(/`/g, '');
        if (reset) await conn.query(`DROP DATABASE IF EXISTS \`${name}\``);
        await conn.query(`CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    } catch (err) {
        if (/denied/i.test(err.message)) {
            const e = new Error(`The database user "${config.db.user}" may not create the demo database ${demoDbName()}. ` +
                'Run the BlitQS installer again (it grants this right), or create that database and give this user access to it.');
            e.status = 409;
            throw e;
        }
        throw err;
    } finally {
        await conn.end().catch(() => {});
    }
}

/**
 * Switches demo mode on or off and restarts the server. The demo database is created first, so a missing
 * right is reported here instead of a server that no longer starts.
 */
async function setDemoMode(enabled, { reset = false } = {}) {
    if (enabled) await ensureDemoDatabase({ reset });
    fs.mkdirSync(path.dirname(config.demo.flagFile), { recursive: true });
    fs.writeFileSync(config.demo.flagFile, JSON.stringify({ enabled: !!enabled, changedAt: new Date().toISOString() }, null, 2));
    console.log(`[demo] Demo mode ${enabled ? 'ON' : 'OFF'}${reset ? ' (demo data reset)' : ''}: restarting the server`);
    // Let the HTTP answer leave first; the supervisor starts the server again on the other database
    // (exit code 75 = restart requested: BlitQS Tray restarts at once without reporting a crash)
    setTimeout(() => process.exit(75), 800);
}

/** Stress-test mode (config.stressTest): <DB_NAME>_stresstest dropped and created empty at every start
 *  (BLITQS_STRESS_TEST_KEEP=1: kept, for the server-restart test). */
async function recreateStressTestDatabase() {
    const name = config.db.name.replace(/`/g, '');
    if (!config.stressTest || !name.endsWith('_stresstest')) throw new Error('Not in stress-test mode');
    const conn = await serverConnection();
    try {
        // BLITQS_STRESS_TEST_KEEP=1: restart test, keep what the previous start created
        if (!/^(1|true|yes)$/i.test(process.env.BLITQS_STRESS_TEST_KEEP || '')) await conn.query(`DROP DATABASE IF EXISTS \`${name}\``);
        await conn.query(`CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    } finally {
        await conn.end().catch(() => {});
    }
}

module.exports = { demoDbName, ensureDemoDatabase, setDemoMode, recreateStressTestDatabase };
