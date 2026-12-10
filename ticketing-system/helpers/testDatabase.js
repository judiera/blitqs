// Database connection test for BlitQS Tray (menu "Database connection…").
// Reads {host, port, database, user, password, ssl, sslVerify} as JSON on stdin, so the password never shows in
// the process list, and prints one JSON line: {"ok": true|false, "message": "..."}.
// Uses the same connection options as models/index.js.
const mysql = require('mysql2/promise');

function explain(err, c) {
    switch (err.code) {
        case 'ECONNREFUSED': return `Nothing answers on ${c.host}:${c.port}. Is the database server running?`;
        case 'ENOTFOUND': case 'EAI_AGAIN': return `Unknown server name: ${c.host}.`;
        case 'ETIMEDOUT': return `No answer from ${c.host}:${c.port} (timeout). Check the address and the firewall.`;
        case 'ER_ACCESS_DENIED_ERROR': return `User "${c.user}" or its password was refused.`;
        case 'ER_BAD_DB_ERROR': return `The server answers, but the database "${c.database}" does not exist.`;
        case 'ER_DBACCESS_DENIED_ERROR': return `User "${c.user}" has no access to the database "${c.database}".`;
        case 'HANDSHAKE_SSL_ERROR': case 'HANDSHAKE_NO_SSL_SUPPORT': return `TLS failed: ${err.message}`;
        default: return err.message || String(err);
    }
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', async () => {
    let c;
    try {
        c = JSON.parse(input);
    } catch {
        console.log(JSON.stringify({ ok: false, message: 'Invalid input.' }));
        process.exit(2);
    }
    const isLocal = /^(localhost|127\.0\.0\.1|::1)$/i.test(c.host || '');
    let conn;
    try {
        conn = await mysql.createConnection({
            host: c.host, port: Number(c.port), user: c.user, password: c.password, database: c.database,
            connectTimeout: 10000,
            allowPublicKeyRetrieval: isLocal,
            ...(c.ssl ? { ssl: { rejectUnauthorized: c.sslVerify !== false } } : {}),
        });
        const [[row]] = await conn.query(
            'SELECT VERSION() AS version, (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()) AS tables');
        console.log(JSON.stringify({ ok: true, message: `Connected: server ${row.version}, database "${c.database}" (${row.tables} tables).` }));
    } catch (err) {
        let message = explain(err, c);
        if (/public key retrieval|RSA public key/i.test(err.message || '')) {
            message = 'This MySQL 8 account needs an encrypted connection from another PC: tick "Encrypt the connection (TLS)".';
        }
        console.log(JSON.stringify({ ok: false, message }));
    } finally {
        if (conn) await conn.end().catch(() => {});
    }
});
