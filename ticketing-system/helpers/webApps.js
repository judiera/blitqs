// Production mode: serves the compiled admin, kiosk and screen apps from the backend process,
// each on its own port (3001, 3003, 3004 by default), so one Node process replaces four dev servers.
// Off unless SERVE_APPS=1 (development uses each app's own dev server on the same ports).
const express = require('express');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

/** The apps and where their build is: <APPS_DIR>/<key> if APPS_DIR is set, else each app's own build folder. */
function appList({ appsDir, ports }) {
    const dir = (key, own) => (appsDir ? path.join(appsDir, key) : path.join(ROOT, ...own));
    return [
        { key: 'admin', name: 'Admin interface', port: ports.admin, dir: dir('admin', ['admin-interface', 'build']) },
        { key: 'kiosk', name: 'Kiosk', port: ports.kiosk, dir: dir('kiosk', ['blitqs_touchscreen', 'build']) },
        { key: 'screen', name: 'Display screen', port: ports.screen, dir: dir('screen', ['blitqs_screen_v2', 'dist']) },
    ];
}

/** Express app serving one single-page app from its build folder. */
function createWebApp(dir) {
    const app = express();
    app.disable('x-powered-by');
    const index = path.join(dir, 'index.html');

    app.use(express.static(dir, {
        index: false,
        setHeaders(res, filePath) {
            res.setHeader('X-Content-Type-Options', 'nosniff');
            // Bundles in static/ (CRA) and assets/ (Vite) have a content hash in their name: cache for a year.
            // Everything else (index.html, sounds, icons) is checked on each load, so updates show at once.
            const rel = path.relative(dir, filePath).split(path.sep)[0];
            res.setHeader('Cache-Control', rel === 'static' || rel === 'assets'
                ? 'public, max-age=31536000, immutable'
                : 'no-cache');
        },
    }));

    // Client-side routes (/agents, /preferences, …) get index.html; a missing file stays a 404.
    app.use((req, res) => {
        if ((req.method !== 'GET' && req.method !== 'HEAD') || path.extname(req.path)) {
            return res.status(404).type('text').send('Not found');
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.sendFile(index);
    });
    return app;
}

/** Starts the apps whose build exists. Returns the http servers (for tests and shutdown). */
function startWebApps(options, log = console) {
    const servers = [];
    for (const a of appList(options)) {
        if (!fs.existsSync(path.join(a.dir, 'index.html'))) {
            log.error(`[web] ${a.name}: no build in ${a.dir}. Run build-apps.ps1 at the BlitQS root.`);
            continue;
        }
        const server = createWebApp(a.dir).listen(a.port, options.host || '0.0.0.0', () => {
            log.log(`[web] ${a.name} on port ${a.port} (${a.dir})`);
        });
        server.on('error', (err) => {
            log.error(err.code === 'EADDRINUSE'
                ? `[web] ${a.name}: port ${a.port} is already in use (is its development server still running?)`
                : `[web] ${a.name}: ${err.message}`);
        });
        servers.push(server);
    }
    return servers;
}

module.exports = { appList, createWebApp, startWebApps };
