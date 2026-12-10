/*
 * Kiosk themes: the whole look of the kiosk as a small, validated JSON object.
 *
 * Stored in site preferences:
 *   touchscreen_theme   -> the active theme (JSON)
 *   touchscreen_themes  -> the saved theme library (JSON array)
 * Exported/imported as .json files with format "qms-kiosk-theme".
 */

export const THEME_FORMAT = 'qms-kiosk-theme';
export const THEME_VERSION = 1;
export const MAX_LIBRARY_SIZE = 30;

export const FONTS = [
  { id: 'segoe', label: 'Segoe UI', css: "'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif" },
  { id: 'arial', label: 'Arial', css: "Arial, 'Helvetica Neue', Helvetica, sans-serif" },
  { id: 'verdana', label: 'Verdana', css: 'Verdana, Geneva, sans-serif' },
  { id: 'tahoma', label: 'Tahoma', css: 'Tahoma, Verdana, sans-serif' },
  { id: 'trebuchet', label: 'Trebuchet MS', css: "'Trebuchet MS', 'Segoe UI', sans-serif" },
  { id: 'calibri', label: 'Calibri', css: "Calibri, 'Segoe UI', sans-serif" },
  { id: 'georgia', label: 'Georgia (serif)', css: "Georgia, 'Times New Roman', serif" },
];

export const TEXT_SIZES = [
  { value: 0.9, label: 'Compact' },
  { value: 1, label: 'Normal' },
  { value: 1.1, label: 'Large' },
  { value: 1.2, label: 'Extra large' },
];

export const TILE_STYLES = [
  { id: 'soft', label: 'Soft' },
  { id: 'outline', label: 'Outline' },
  { id: 'solid', label: 'Solid color' },
];

export const BACKGROUNDS = [
  { id: 'plain', label: 'Plain' },
  { id: 'glow', label: 'Soft glow' },
  { id: 'wash', label: 'Brand wash' },
];

export const LANGS = ['fr', 'mg', 'en'];

export const DEFAULT_THEME = {
  name: 'Clarté',
  colors: {
    brand: '#0f5fbf',
    background: '#f3f5f9',
    surface: '#ffffff',
    text: '#0f172a',
    muted: '#64748b',
  },
  shape: { radius: 24, tileStyle: 'soft', background: 'glow' },
  typography: { font: 'segoe', scale: 1 },
  content: {
    showClock: true,
    showWelcome: true,
    showDescriptions: true,
    welcomeTitle: { fr: '', mg: '', en: '' },
    welcomeSubtitle: { fr: '', mg: '', en: '' },
  },
};

// ---------- Validation (imported files and stored values are untrusted) ----------

const HEX = /^#[0-9a-f]{6}$/i;
const hex = (value, fallback) => (typeof value === 'string' && HEX.test(value.trim()) ? value.trim().toLowerCase() : fallback);
const oneOf = (value, options, fallback) => (options.includes(value) ? value : fallback);
const bool = (value, fallback) => (typeof value === 'boolean' ? value : fallback);
const text = (value, max = 120) => (typeof value === 'string' ? value.slice(0, max) : '');
const perLang = (value) => Object.fromEntries(LANGS.map(l => [l, text(value?.[l])]));

export function normalizeTheme(raw) {
  const d = DEFAULT_THEME;
  const r = raw && typeof raw === 'object' ? raw : {};
  const radius = Number(r.shape?.radius);
  const scale = Number(r.typography?.scale);

  return {
    name: text(r.name, 60).trim() || 'Untitled',
    colors: {
      brand: hex(r.colors?.brand, d.colors.brand),
      background: hex(r.colors?.background, d.colors.background),
      surface: hex(r.colors?.surface, d.colors.surface),
      text: hex(r.colors?.text, d.colors.text),
      muted: hex(r.colors?.muted, d.colors.muted),
    },
    shape: {
      radius: Number.isFinite(radius) ? Math.min(40, Math.max(0, Math.round(radius))) : d.shape.radius,
      tileStyle: oneOf(r.shape?.tileStyle, TILE_STYLES.map(s => s.id), d.shape.tileStyle),
      background: oneOf(r.shape?.background, BACKGROUNDS.map(b => b.id), d.shape.background),
    },
    typography: {
      font: oneOf(r.typography?.font, FONTS.map(f => f.id), d.typography.font),
      scale: TEXT_SIZES.some(s => s.value === scale) ? scale : d.typography.scale,
    },
    content: {
      showClock: bool(r.content?.showClock, d.content.showClock),
      showWelcome: bool(r.content?.showWelcome, d.content.showWelcome),
      showDescriptions: bool(r.content?.showDescriptions, d.content.showDescriptions),
      welcomeTitle: perLang(r.content?.welcomeTitle),
      welcomeSubtitle: perLang(r.content?.welcomeSubtitle),
    },
  };
}

// ---------- Built-in presets (after normalizeTheme's helpers are initialised) ----------

const preset = (name, colors, shape = {}, typography = {}) => normalizeTheme({
  ...DEFAULT_THEME,
  name,
  colors: { ...DEFAULT_THEME.colors, ...colors },
  shape: { ...DEFAULT_THEME.shape, ...shape },
  typography: { ...DEFAULT_THEME.typography, ...typography },
});

export const PRESETS = [
  preset('Clarté', {}),
  preset('Nuit', { brand: '#3b82f6', background: '#0b1120', surface: '#151e32', text: '#f1f5f9', muted: '#94a3b8' }),
  preset('Marine', { brand: '#0b3d91', background: '#eef2f8', surface: '#ffffff', text: '#0b1b3a', muted: '#5b6b86' }, { tileStyle: 'outline', background: 'wash', radius: 16 }),
  preset('Sable', { brand: '#b45309', background: '#f7f3ec', surface: '#fffdf8', text: '#292524', muted: '#78716c' }, { radius: 28 }),
  preset('Émeraude', { brand: '#047857', background: '#f0f7f4', surface: '#ffffff', text: '#052e22', muted: '#5f7a70' }, { tileStyle: 'solid' }),
  preset('Contraste élevé', { brand: '#0037a5', background: '#ffffff', surface: '#ffffff', text: '#000000', muted: '#333333' }, { tileStyle: 'outline', background: 'plain', radius: 12 }, { scale: 1.1 }),
];

export function parseThemeJson(json, fallback = null) {
  try {
    return normalizeTheme(JSON.parse(json));
  } catch {
    return fallback;
  }
}

export function parseLibrary(json) {
  try {
    const list = JSON.parse(json);
    return Array.isArray(list) ? list.slice(0, MAX_LIBRARY_SIZE).map(normalizeTheme) : [];
  } catch {
    return [];
  }
}

/** Accepts an exported file ({ format, version, theme }) or a bare theme object. */
export function themeFromFileText(fileText) {
  const data = JSON.parse(fileText); // throws on invalid JSON
  if (data?.format && data.format !== THEME_FORMAT) throw new Error('This file is not a BlitQS kiosk theme.');
  return normalizeTheme(data?.theme ?? data);
}

export function themeToFileText(theme) {
  return JSON.stringify({ format: THEME_FORMAT, version: THEME_VERSION, exportedAt: new Date().toISOString(), theme }, null, 2);
}

export const sameTheme = (a, b) => JSON.stringify(normalizeTheme(a)) === JSON.stringify(normalizeTheme(b));

// ---------- Applying ----------

const THEME_CLASSES = [
  ...TILE_STYLES.map(s => `ts-tiles-${s.id}`),
  ...BACKGROUNDS.map(b => `ts-bg-${b.id}`),
  'ts-hide-clock', 'ts-hide-descriptions',
];

/** Writes the theme to CSS variables and classes on <html>. */
export function applyTheme(theme) {
  const t = normalizeTheme(theme);
  const root = document.documentElement;
  const vars = {
    '--ts-brand': t.colors.brand,
    '--ts-bg': t.colors.background,
    '--ts-surface': t.colors.surface,
    '--ts-text': t.colors.text,
    '--ts-muted': t.colors.muted,
    '--ts-radius': `${t.shape.radius}px`,
    '--ts-font': (FONTS.find(f => f.id === t.typography.font) || FONTS[0]).css,
    '--ts-zoom': String(t.typography.scale),
  };
  Object.entries(vars).forEach(([name, value]) => root.style.setProperty(name, value));

  root.classList.remove(...THEME_CLASSES);
  root.classList.add(`ts-tiles-${t.shape.tileStyle}`, `ts-bg-${t.shape.background}`);
  if (!t.content.showClock) root.classList.add('ts-hide-clock');
  if (!t.content.showDescriptions) root.classList.add('ts-hide-descriptions');
}
