// Production mode: static serving of a built single-page app.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { appList, createWebApp, startWebApps } = require('../helpers/webApps');

let dir;
let server;
let base;

beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qms-web-'));
    fs.mkdirSync(path.join(dir, 'static', 'js'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), '<html>app</html>');
    fs.writeFileSync(path.join(dir, 'static', 'js', 'main.abc123.js'), 'console.log(1)');
    fs.writeFileSync(path.join(dir, 'chime.mp3'), 'x');
    server = createWebApp(dir).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
});

test('root and client-side routes get index.html, not cached', async () => {
    for (const p of ['/', '/agents', '/setup/step/2?x=1']) {
        const res = await fetch(base + p);
        expect(res.status).toBe(200);
        expect(await res.text()).toBe('<html>app</html>');
        expect(res.headers.get('cache-control')).toBe('no-cache');
    }
});

test('hashed bundles are cached for a year, other files are revalidated', async () => {
    const js = await fetch(base + '/static/js/main.abc123.js');
    expect(js.status).toBe(200);
    expect(js.headers.get('cache-control')).toMatch(/immutable/);
    expect(js.headers.get('x-content-type-options')).toBe('nosniff');
    const mp3 = await fetch(base + '/chime.mp3');
    expect(mp3.headers.get('cache-control')).toBe('no-cache');
});

test('a missing file is a 404, not index.html', async () => {
    const res = await fetch(base + '/static/js/missing.js');
    expect(res.status).toBe(404);
    expect((await fetch(base + '/', { method: 'POST' })).status).toBe(404);
});

test('no path traversal out of the build folder', async () => {
    const res = await fetch(base + '/..%2f..%2fwindows%2fwin.ini');
    expect(res.status).toBe(404);
});

test('build folders: each app folder by default, APPS_DIR/<key> when set', () => {
    const ports = { admin: 1, kiosk: 2, screen: 3 };
    const own = appList({ ports });
    expect(own.map((a) => path.basename(path.dirname(a.dir)) + '/' + path.basename(a.dir)))
        .toEqual(['admin-interface/build', 'blitqs_touchscreen/build', 'blitqs_screen_v2/dist']);
    const shared = appList({ appsDir: 'C:\\BlitQS\\apps', ports });
    expect(shared.map((a) => a.dir)).toEqual(['admin', 'kiosk', 'screen'].map((k) => path.join('C:\\BlitQS\\apps', k)));
});

test('an app without a build is skipped with a clear message', () => {
    const log = { log: jest.fn(), error: jest.fn() };
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'qms-empty-'));
    const servers = startWebApps({ appsDir: empty, ports: { admin: 0, kiosk: 0, screen: 0 }, host: '127.0.0.1' }, log);
    expect(servers).toHaveLength(0);
    expect(log.error).toHaveBeenCalledTimes(3);
    expect(log.error.mock.calls[0][0]).toMatch(/build-apps\.ps1/);
    fs.rmSync(empty, { recursive: true, force: true });
});
