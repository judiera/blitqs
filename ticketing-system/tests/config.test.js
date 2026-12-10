// Installed copy: BLITQS_DATA_DIR moves the configuration file and the uploaded files out of the program folder.
const path = require('path');

const load = (env) => {
    const saved = { ...process.env };
    Object.assign(process.env, env);
    try {
        let config;
        jest.isolateModules(() => { config = require('../config'); });
        return config;
    } finally {
        process.env = saved;
    }
};

test('without BLITQS_DATA_DIR: .env and uploads stay in ticketing-system', () => {
    const config = load({ BLITQS_DATA_DIR: '' });
    const here = path.join(__dirname, '..');
    expect(config.dataDir).toBeNull();
    expect(config.envFile).toBe(path.join(here, '.env'));
    expect(config.paths).toEqual({
        media: path.join(here, 'media'),
        gallery: path.join(here, 'gallery'),
        branding: path.join(here, 'branding'),
        backups: path.join(here, 'backups'),
    });
});

test('with BLITQS_DATA_DIR: config/server.env and uploads in the data folder', () => {
    const data = path.resolve('C:/ProgramData/BlitQS');
    const config = load({ BLITQS_DATA_DIR: data });
    expect(config.dataDir).toBe(data);
    expect(config.envFile).toBe(path.join(data, 'config', 'server.env'));
    expect(config.paths.media).toBe(path.join(data, 'media'));
    expect(config.paths.gallery).toBe(path.join(data, 'gallery'));
    expect(config.paths.branding).toBe(path.join(data, 'branding'));
    expect(config.paths.backups).toBe(path.join(data, 'backups'));
});

test('production web apps are off unless SERVE_APPS is set', () => {
    expect(load({ SERVE_APPS: '' }).webApps.enabled).toBe(false);
    expect(load({ SERVE_APPS: '1' }).webApps.enabled).toBe(true);
    expect(load({ SERVE_APPS: '1', APPS_DIR: 'C:/BlitQS/apps', ADMIN_PORT: '8001' }).webApps)
        .toMatchObject({ appsDir: 'C:/BlitQS/apps', ports: { admin: 8001, kiosk: 3003, screen: 3004 } });
});
