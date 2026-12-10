/**
 * Screen themes (layouts) stored on the server (backend /display-configs), per screen number.
 * Reading is public; saving, uploading and deleting need an admin login (token kept in
 * localStorage "token", sent by utils/api.js as x-auth-token).
 */
import api from './api';

const TOKEN_KEY = 'token';

/** The part of a layout that is saved (the editor state). */
export const layoutData = ({ screenWidth, screenHeight, widgets, gridSize, cardProps, canvasBg }) => ({
  version: 3, screenWidth, screenHeight, widgets, gridSize, cardProps, canvasBg,
});

const errorText = (err, fallback) => {
  const data = err?.response?.data;
  if (typeof data === 'string' && data.trim()) return data; // e.g. "Invalid credentials"
  return data?.error || fallback || err?.message;
};

/** Calls the API; throws an Error with the server's message. 401/403 also log out. */
async function call(promise, fallback) {
  try {
    return (await promise).data;
  } catch (err) {
    const status = err?.response?.status;
    if (status === 401 || status === 403) localStorage.removeItem(TOKEN_KEY);
    const e = new Error(status === 401 ? 'Login expired, sign in again' : errorText(err, fallback));
    e.status = status;
    throw e;
  }
}

export const listLayouts = () => call(api.get('/display-configs'), 'Could not load the themes');
export const listScreens = () => call(api.get('/display-configs/screens'), 'Could not load the screens');
export const getLayout = (id) => call(api.get(`/display-configs/${id}`), 'Could not load the theme');
export const getLayoutByName = (name) => call(api.get(`/display-configs/by-name/${encodeURIComponent(name)}`), 'Theme not found');
/** Theme a screen shows (its own theme in use, else the one for all screens), or null. */
export const getScreenTheme = (screen) => call(
  api.get(screen ? `/display-configs/for-screen/${encodeURIComponent(screen)}` : '/display-configs/active'),
  'Could not load the theme of this screen',
);

/** { name, config, screenId?, description?, isActive? } */
export const createLayout = (theme) => call(api.post('/display-configs', theme), 'Could not save the theme');
/** Upload a file: config is the file content (layout, .blt export or widget list). */
export const uploadLayout = (theme) => call(api.post('/display-configs/import', theme), 'Could not upload the file');
export const updateLayout = (id, changes) => call(api.put(`/display-configs/${id}`, changes), 'Could not save the theme');
export const saveLayout = (id, config) => updateLayout(id, { config });
export const putInUse = (id) => updateLayout(id, { isActive: true });
export const deleteLayout = (id) => call(api.delete(`/display-configs/${id}`), 'Could not delete the theme');

/* ---------------------------------------------------------------- this screen's number */

const SCREEN_KEY = 'screenNumber';

/** This PC's screen number ("" = not set: shows the theme for all screens). ?screen=N in the URL wins. */
export function screenNumber() {
  const fromUrl = new URLSearchParams(window.location.search).get('screen');
  if (fromUrl !== null) return fromUrl.trim();
  return (localStorage.getItem(SCREEN_KEY) || '').trim();
}

/**
 * Screen filter of a calls widget: its own setting, else this display's number.
 * "all" (or no number anywhere) = every call. Returns '' for no filter.
 */
export function callsFilter(widgetScreenId) {
  const own = String(widgetScreenId ?? '').trim();
  if (own.toLowerCase() === 'all') return '';
  return own || screenNumber();
}

export const screenFromUrl = () => new URLSearchParams(window.location.search).get('screen') !== null;

export function setScreenNumber(value) {
  const v = String(value ?? '').trim();
  if (v) localStorage.setItem(SCREEN_KEY, v); else localStorage.removeItem(SCREEN_KEY);
}

export const screenLabel = (screen) => (screen === null || screen === undefined || screen === '' ? 'All screens' : `Screen ${screen}`);

/* ---------------------------------------------------------------- admin login */

function tokenPayload() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return null;
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part));
  } catch {
    return null;
  }
}

/** Logged in as an admin with a token that has not expired. */
export function isAdmin() {
  const p = tokenPayload();
  return !!p && p.role === 'admin' && (!p.exp || p.exp * 1000 > Date.now() + 5000);
}

export const adminName = () => tokenPayload()?.agentName || '';

export async function login(agentName, password) {
  const data = await call(api.post('/auth/login', { agentName, password }), 'Login failed');
  if (data.mustChangePassword) {
    throw new Error('This account still has its default password. Sign in to the administration (port 3001) once to choose a new one.');
  }
  localStorage.setItem(TOKEN_KEY, data.token);
  if (!isAdmin()) {
    localStorage.removeItem(TOKEN_KEY);
    throw new Error('Only an administrator can change screen themes');
  }
}

export const logout = () => localStorage.removeItem(TOKEN_KEY);
