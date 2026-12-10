/**
 * Display screen themes (a theme = a screen layout), stored centrally in table display_configs.
 *
 * Every theme belongs to a screen (screenId = the screen number agents and counters use), or to
 * all screens (screenId null). Each screen has at most one theme in use (isActive); a screen whose
 * own themes are all unused shows the theme in use for all screens.
 *
 * Reads are public (screens have no login) and come from memory. Writes are admin only.
 *
 * GET    /display-configs                     list (no layout data): id, name, description, screenId,
 *                                             isActive (= in use on its screen), widgetCount, updatedAt
 * GET    /display-configs/screens             known screens: [{ screenId, name, counters: [names], themes }]
 *                                             (names: site preference display_screens = [{ id, name }])
 * GET    /display-configs/for-screen/:screen  the theme a screen shows (its own, else the shared one), or null
 * GET    /display-configs/active              the theme in use for all screens (or null)
 * GET    /display-configs/by-name/:name       one theme by name (case-insensitive)
 * GET    /display-configs/:id                 one theme with its data
 * GET    /display-configs/:id/export          download as a .blt file
 * POST   /display-configs                     (admin) { name, description?, config, screenId?, isActive? }
 * POST   /display-configs/import              (admin) same; config = the file content: a layout,
 *                                             a .blt export or a bare widget list
 * PUT    /display-configs/:id                 (admin) { name?, description?, config?, screenId?, isActive? }
 * DELETE /display-configs/:id                 (admin)
 *
 * A layout (config) is { widgets: [...], screenWidth?, screenHeight?, gridSize?, cardProps?, canvasBg?, version? }.
 * Names are unique (case-insensitive), 1-100 characters.
 */
const express = require('express');
const router = express.Router();
const db = require('../models');
const DisplayConfig = db.DisplayConfig;
const store = require('../helpers/memoryStore'); // reads from memory, refreshed on every write
const { adminAuth } = require('../middleware/auth');
const { screensOf } = require('../helpers/screens');

const MAX_NAME = 100;

const summary = (c) => ({
  id: c.id,
  name: c.name,
  description: c.description,
  screenId: c.screenId,
  isActive: !!c.isActive,
  widgetCount: Array.isArray(c.config?.widgets) ? c.config.widgets.length : 0,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

/** Screen number as stored ("2"), or null for all screens. */
const screenKey = (value) => {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s === '' || s.toLowerCase() === 'all' ? null : s.slice(0, 20);
};
const sameScreen = (a, b) => screenKey(a) === screenKey(b);

/** Theme shown by a screen: its own theme in use, else the one in use for all screens. */
const themeForScreen = (screen) => {
  const key = screenKey(screen);
  return (key !== null && store.displayConfigs.find(c => c.isActive && sameScreen(c.screenId, key)))
    || store.displayConfigs.find(c => c.isActive && screenKey(c.screenId) === null);
};

/** Only one theme in use per screen. */
const releaseScreen = (screen, exceptId) => {
  const key = screenKey(screen);
  const ids = store.displayConfigs
    .filter(c => c.isActive && sameScreen(c.screenId, key) && Number(c.id) !== Number(exceptId))
    .map(c => c.id);
  return ids.length ? DisplayConfig.update({ isActive: false }, { where: { id: ids } }) : null;
};

const cleanName = (name) => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '');

/** Error message, or null when the name is usable. */
function nameProblem(name, exceptId) {
  if (!name) return 'A name is required';
  if (name.length > MAX_NAME) return `The name is limited to ${MAX_NAME} characters`;
  const lower = name.toLowerCase();
  const taken = store.displayConfigs.find(c => String(c.name).toLowerCase() === lower && Number(c.id) !== Number(exceptId));
  return taken ? `A theme named "${taken.name}" already exists` : null;
}

/** The layout itself; accepts a .blt export ({ config: layout }) or a bare widget list. */
function unwrapLayout(value) {
  let layout = value;
  if (typeof layout === 'string') {
    try { layout = JSON.parse(layout); } catch { return null; }
  }
  if (layout && !Array.isArray(layout) && layout.config && !layout.widgets) layout = layout.config; // .blt export
  if (Array.isArray(layout)) layout = { widgets: layout };
  return layout && typeof layout === 'object' && Array.isArray(layout.widgets) ? layout : null;
}

const fail = (res, status, error) => res.status(status).json({ error });

// List (without layout data)
router.get('/', (req, res) => {
  const list = store.displayConfigs.all()
    .map(summary)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  res.json(list);
});

/** Named screens set up by the admin (site preference display_screens: [{ id, name }]). */
const namedScreens = () => {
  try {
    const list = JSON.parse(store.preference('display_screens', '[]') || '[]');
    return Array.isArray(list) ? list.filter(s => s && screenKey(s.id) !== null) : [];
  } catch {
    return [];
  }
};

// Known screens: named ones, plus numbers used by counters, agents and themes
router.get('/screens', (req, res) => {
  const screens = new Map();
  const add = (id) => {
    const key = screenKey(id);
    if (key !== null && !screens.has(key)) screens.set(key, { screenId: key, name: '', counters: [], themes: 0 });
    return key === null ? null : screens.get(key);
  };
  namedScreens().forEach(s => { add(s.id).name = String(s.name || '').trim(); });
  store.counters.all().forEach(c => screensOf(c.screenID).forEach(id => { const s = add(id); if (s && c.name) s.counters.push(c.name); }));
  store.agents.all().forEach(a => { if (String(a.screenID ?? '0') !== '0') add(a.screenID); }); // 0 = agent default, no screen
  store.displayConfigs.all().forEach(c => { const s = add(c.screenId); if (s) s.themes += 1; });
  res.json([...screens.values()].sort((a, b) => a.screenId.localeCompare(b.screenId, undefined, { numeric: true })));
});

// Theme a screen shows
router.get('/for-screen/:screen', (req, res) => {
  res.json(themeForScreen(req.params.screen));
});

// Theme in use for all screens
router.get('/active', (req, res) => {
  res.json(themeForScreen(null));
});

// One layout by name
router.get('/by-name/:name', (req, res) => {
  const lower = cleanName(req.params.name).toLowerCase();
  const config = store.displayConfigs.find(c => String(c.name).toLowerCase() === lower);
  if (!config) return fail(res, 404, 'Theme not found');
  res.json(config);
});

// One layout by id
router.get('/:id(\\d+)', (req, res) => {
  const config = store.displayConfigs.get(req.params.id);
  if (!config) return fail(res, 404, 'Theme not found');
  res.json(config);
});

// Download as .blt
router.get('/:id(\\d+)/export', (req, res) => {
  const config = store.displayConfigs.get(req.params.id);
  if (!config) return fail(res, 404, 'Theme not found');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${config.name.replace(/[^a-z0-9]/gi, '_')}.blt"`);
  res.json({
    name: config.name,
    description: config.description,
    config: config.config,
    screenId: config.screenId,
    exportedAt: new Date().toISOString(),
    version: '1.0',
  });
});

async function createLayout(req, res, { defaultDescription = null } = {}) {
  try {
    const name = cleanName(req.body.name);
    const problem = nameProblem(name);
    if (problem) return fail(res, problem.includes('exists') ? 409 : 400, problem);
    const layout = unwrapLayout(req.body.config);
    if (!layout) return fail(res, 400, 'This is not a screen theme (no widget list found)');

    const screenId = screenKey(req.body.screenId);
    const isActive = !!req.body.isActive;
    if (isActive) await releaseScreen(screenId);
    const created = await DisplayConfig.create({
      name,
      description: (req.body.description ?? defaultDescription) || null,
      config: layout,
      screenId,
      isActive,
    });
    res.status(201).json(store.displayConfigs.get(created.id) || created);
  } catch (error) {
    fail(res, 500, error.message);
  }
}

// Create from the editor
router.post('/', adminAuth, (req, res) => createLayout(req, res));

// Upload a layout file with a name
router.post('/import', adminAuth, (req, res) => createLayout(req, res, { defaultDescription: 'Uploaded file' }));

// Update (rename, save the layout, move to another screen, put in use)
router.put('/:id(\\d+)', adminAuth, async (req, res) => {
  try {
    const displayConfig = await DisplayConfig.findByPk(req.params.id);
    if (!displayConfig) return fail(res, 404, 'Theme not found');

    const { description, screenId, isActive } = req.body;
    const changes = {};
    if (req.body.name !== undefined) {
      const name = cleanName(req.body.name);
      const problem = nameProblem(name, displayConfig.id);
      if (problem) return fail(res, problem.includes('exists') ? 409 : 400, problem);
      changes.name = name;
    }
    if (req.body.config !== undefined) {
      const layout = unwrapLayout(req.body.config);
      if (!layout) return fail(res, 400, 'This is not a screen theme (no widget list found)');
      changes.config = layout;
    }
    if (description !== undefined) changes.description = description || null;
    if (screenId !== undefined) changes.screenId = screenKey(screenId);
    if (isActive !== undefined) changes.isActive = !!isActive;

    // Only one theme in use per screen
    const finalScreen = changes.screenId !== undefined ? changes.screenId : displayConfig.screenId;
    const finalActive = changes.isActive !== undefined ? changes.isActive : displayConfig.isActive;
    if (finalActive) await releaseScreen(finalScreen, displayConfig.id);
    await displayConfig.update(changes);
    res.json(store.displayConfigs.get(displayConfig.id) || displayConfig);
  } catch (error) {
    fail(res, 500, error.message);
  }
});

router.delete('/:id(\\d+)', adminAuth, async (req, res) => {
  try {
    const config = await DisplayConfig.findByPk(req.params.id);
    if (!config) return fail(res, 404, 'Theme not found');
    await config.destroy();
    res.json({ message: 'Theme deleted' });
  } catch (error) {
    fail(res, 500, error.message);
  }
});

module.exports = router;
