import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import LineWidget from './components/LineWidget.jsx';
import EmergencyAlertWidget from './components/EmergencyAlertWidget.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { buildDefaultLayout } from './layouts/defaultLayout.js';
import { WIDGETS, widgetDef } from './widgets/registry.jsx';
import WidgetFrame from './editor/WidgetFrame.jsx';
import PropertyPanel from './editor/PropertyPanel.jsx';
import EditorToolbar from './editor/EditorToolbar.jsx';
import ThemesDialog from './editor/ThemesDialog.jsx';
import appBuild from './appBuild.js';
import {
  getLayoutByName, getScreenTheme, saveLayout, isAdmin, layoutData, screenNumber, screenFromUrl, setScreenNumber,
} from './utils/layoutsApi.js';
import './editor/editor.css';

/*
 * Themes (screen layouts) are stored on the server, per screen number (backend /display-configs).
 * Live mode shows the theme in use for this PC's screen number (?screen=N, or chosen in the Themes
 * window), else the theme for all screens; it checks every THEME_POLL_MS and follows changes.
 * ?layout=<name> shows that theme instead.
 * The editor works on one theme at a time; unsaved edits are kept on this PC (DRAFT_KEY).
 * CACHE_KEY keeps the last theme shown, used when the backend cannot be reached.
 */
const CACHE_KEY = 'screenPattern';
const DRAFT_KEY = 'screenThemeDraft';
const THEME_POLL_MS = 15000;
const UNSAVED = '__unsaved__'; // savedJson marker: content not saved on the server

const readJson = (key) => {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
};
/** What we keep about a server theme (everything but the layout). */
const metaOf = (record) => (record ? {
  id: record.id, name: record.name, updatedAt: record.updatedAt, screenId: record.screenId ?? null, isActive: !!record.isActive,
} : null);
const fixedTheme = new URLSearchParams(window.location.search).get('layout');
const SNAP_KEY = 'screenEditorSnap';
const SNAP_STEP = 8;
const HISTORY_LIMIT = 60;
const DEFAULT_CANVAS_BG = '#0d1220';
const EDITOR_TOOLBAR_H = 48;
const EDITOR_PANEL_W = 320;
const STAGE_MARGIN = 28;

/** Window size, kept up to date. */
function useWindowSize() {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

// Global card style used by "classic" ticket rows that have no own card style
const DEFAULT_CARD_PROPS = {
  title: 'Guichet 1', ticketNumber: 42, borderStyle: 'none', boxShadow: '0 6px 18px rgba(0,0,0,0.35)', borderRadius: 14,
  titleBg: '#0f5fbf', titleFg: '#ffffff', titleSize: 24, titleFont: "'Segoe UI', Arial, sans-serif", titleAlignH: 'center', titleAlignV: 'center', titlePadding: '8px 14px',
  contentBg: '#ffffff', contentFg: '#0f172a', contentSize: 56, contentFont: "'Segoe UI', Arial, sans-serif", contentAlignH: 'center', contentAlignV: 'center', contentPadding: '4px',
};

let idSeq = 0;
const newId = () => Date.now() + (idSeq++) / 1000;

/**
 * The former "Counter board" and "Next tickets per counter" (forecast) widgets are now one
 * "Counters" widget (type counterBoard) with show = current | next | both and layout = cards | table.
 */
function migrateCounters(w) {
  if (!w) return w;
  const p = w.props || {};
  if (w.type === 'forecast') {
    const keep = ['x', 'y', 'width', 'height', 'zIndex', 'lang', 'counterPrefix', 'showTitle', 'showSubtitle', 'background', 'cellBg', 'textColor', 'mutedColor', 'radius', 'fontScale', 'refreshInterval'];
    const props = Object.fromEntries(keep.filter(k => p[k] !== undefined).map(k => [k, p[k]]));
    // Old automatic titles become the new automatic title
    const autoTitles = ['', 'Prochains tickets · Next tickets', 'Counter Forecast'];
    return {
      ...w,
      type: 'counterBoard',
      props: {
        ...props,
        show: 'next',
        layout: 'table',
        title: autoTitles.includes(p.title || '') ? '' : p.title,
        showSubtitle: p.showSubtitle !== false,
        accent: p.accent || p.highlightColor || undefined,
      },
    };
  }
  if (w.type === 'media' && p.muted === undefined) {
    // Older playlists played video sound at full volume: keep that, add lowering during announcements
    return { ...w, props: { ...p, muted: false, volume: 100, duckOnCall: true, duckVolume: 10 } };
  }
  if (w.type === 'calls' && !p.announce) {
    // Older "Now serving" widgets: two switches → one announcement mode, new settings at their defaults
    const announce = p.voice ? (p.chime === false ? 'voice' : 'both') : (p.chime === false ? 'none' : 'chime');
    return { ...w, props: { chimeSound: 'twoTone', volume: 80, voiceRepeat: 1, ...p, announce } };
  }
  if (w.type === 'counterBoard' && !p.show) {
    const { showNext, ...rest } = p;
    return { ...w, props: { ...rest, show: showNext ? 'both' : 'current', layout: rest.layout || 'cards' } };
  }
  return w;
}

/** Bring older saved layouts up to date (grid-snapped text widgets become free-positioned). */
function migrate(widgets, gridSize = 10, W = window.innerWidth, H = window.innerHeight) {
  return (widgets || [])
    .map(migrateCounters)
    .filter(w => w && WIDGETS[w.type])
    .map(w => {
      const widget = { ...w, id: w.id ?? newId(), props: { ...(w.props || {}) } };
      if (widget.type === 'text' && widget.props.snapToGrid !== false) {
        const cellW = W / gridSize;
        const cellH = H / gridSize;
        const cell = widget.cell ?? 0;
        widget.props = {
          ...widget.props,
          x: Math.round((cell % gridSize) * cellW),
          y: Math.round(Math.floor(cell / gridSize) * cellH),
          width: Math.round((widget.colSpan || 4) * cellW),
          height: Math.round((widget.rowSpan || 2) * cellH),
          snapToGrid: false,
        };
      }
      return widget;
    });
}

function App() {
  const [widgets, setWidgets] = useState([]);
  const [cardProps, setCardProps] = useState(DEFAULT_CARD_PROPS);
  const [canvasBg, setCanvasBg] = useState(DEFAULT_CANVAS_BG);
  // Design resolution: widgets are positioned in this coordinate space, then scaled to the window
  const [screenSize, setScreenSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const win = useWindowSize();
  const [gridSize, setGridSize] = useState(10);
  const [mode, setMode] = useState('live');
  const [selectedId, setSelectedId] = useState(null);
  const [snap, setSnap] = useState(() => localStorage.getItem(SNAP_KEY) !== 'false');
  const [history, setHistory] = useState({ past: [], future: [] });
  const [emergencyAlert, setEmergencyAlert] = useState(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  // Name, version and build number, shown in a corner for the first seconds after the screen starts
  const [showVersion, setShowVersion] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setShowVersion(false), 10000);
    return () => clearTimeout(t);
  }, []);
  const [screen, setScreen] = useState(screenNumber);       // this PC's screen number ('' = not set)
  const [shown, setShown] = useState(null);                 // theme shown in live mode (meta), or null
  const [editing, setEditing] = useState(null);             // theme open in the editor (meta), or null
  const [savedJson, setSavedJson] = useState(null);         // editor content as last loaded / saved
  const [cleanTick, setCleanTick] = useState(0);
  const [themesOpen, setThemesOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const pendingSnapshot = useRef(null);
  const lastRecord = useRef(0);
  const editMode = mode === 'edit';

  // ---------------------------------------------------------------- persistence
  const applyLayout = useCallback((layout) => {
    // Layouts saved before the design resolution existed were made at this window's size
    const w = Number(layout.screenWidth) || window.innerWidth;
    const h = Number(layout.screenHeight) || window.innerHeight;
    setScreenSize({ w, h });
    setWidgets(migrate(layout.widgets, layout.gridSize || 10, w, h));
    setGridSize(layout.gridSize || 10);
    setCardProps(layout.cardProps || DEFAULT_CARD_PROPS);
    setCanvasBg(layout.canvasBg || DEFAULT_CANVAS_BG);
  }, []);

  const currentJson = useMemo(() => JSON.stringify(layoutData({
    screenWidth: screenSize.w, screenHeight: screenSize.h, widgets, gridSize, cardProps, canvasBg,
  })), [widgets, gridSize, cardProps, canvasBg, screenSize]);
  const currentJsonRef = useRef(currentJson);
  currentJsonRef.current = currentJson;

  /** The layout now on screen is the saved one (call in the same update as applyLayout). */
  const markClean = useCallback(() => setCleanTick(t => t + 1), []);
  useEffect(() => { if (cleanTick) setSavedJson(currentJsonRef.current); }, [cleanTick]);
  const dirty = isLoaded && savedJson !== null && currentJson !== savedJson;

  /** Theme this screen should show now: { record } (null = none on the server), or null when unreachable. */
  const fetchScreenTheme = useCallback(async (screenNo) => {
    try {
      return { record: fixedTheme ? await getLayoutByName(fixedTheme) : await getScreenTheme(screenNo) };
    } catch (err) {
      return err.status === 404 ? { record: null } : null;
    }
  }, []);

  /** Show a server theme in live mode. */
  const showRecord = useCallback((theme) => {
    applyLayout(theme.config);
    setShown(metaOf(theme));
    markClean();
  }, [applyLayout, markClean]);

  // Startup
  useEffect(() => {
    let cancelled = false;
    localStorage.removeItem('screenLayoutLink'); // replaced by screen numbers
    (async () => {
      const result = await fetchScreenTheme(screenNumber());
      if (cancelled) return;
      const cached = readJson(CACHE_KEY);
      const cachedLayout = cached && Array.isArray(cached.widgets) && cached.widgets.length > 0 ? cached : null;
      if (result?.record) {
        showRecord(result.record);
      } else {
        // Unreachable, or no theme on the server yet: last theme shown here, else the built-in default
        applyLayout(cachedLayout || buildDefaultLayout(window.innerWidth, window.innerHeight));
        markClean();
      }
      setIsLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [applyLayout, markClean, fetchScreenTheme, showRecord]);

  // Copy of what is shown live (used when the backend is unreachable at startup)
  useEffect(() => {
    if (!isLoaded || editMode) return;
    localStorage.setItem(CACHE_KEY, currentJson);
  }, [currentJson, isLoaded, editMode]);

  // Unsaved editor changes survive a reload of the page
  useEffect(() => {
    if (!isLoaded || !editMode) return;
    if (dirty) localStorage.setItem(DRAFT_KEY, JSON.stringify({ editing, layout: JSON.parse(currentJson) }));
    else localStorage.removeItem(DRAFT_KEY);
  }, [currentJson, dirty, editing, editMode, isLoaded]);

  // Live mode: follow the theme chosen for this screen and its saved changes (from any PC)
  useEffect(() => {
    if (!isLoaded || editMode) return undefined;
    let alive = true;
    const check = async () => {
      const result = await fetchScreenTheme(screen);
      if (!alive || !result) return;
      const r = result.record;
      if (r && (r.id !== shown?.id || r.updatedAt !== shown?.updatedAt)) showRecord(r);
      else if (!r && shown) setShown(null); // removed on the server: keep showing it
    };
    const id = setInterval(check, THEME_POLL_MS);
    return () => { alive = false; clearInterval(id); };
  }, [isLoaded, editMode, screen, shown, fetchScreenTheme, showRecord]);

  /** Live → editor: edit the theme shown, or the unsaved changes left on this PC. */
  const enterEdit = () => {
    const draft = readJson(DRAFT_KEY);
    const usable = draft && Array.isArray(draft.layout?.widgets)
      && !(draft.editing && shown && draft.editing.id === shown.id && draft.editing.updatedAt !== shown.updatedAt); // saved elsewhere since
    if (usable) {
      record(widgetsRef.current);
      setEditing(draft.editing || null);
      applyLayout(draft.layout);
      // Same theme as shown: dirty is computed against it; another theme or a new one: not saved
      if (!draft.editing || draft.editing.id !== shown?.id) setSavedJson(UNSAVED);
    } else {
      if (draft) localStorage.removeItem(DRAFT_KEY);
      setEditing(shown);
      if (!shown) setSavedJson(UNSAVED); // not saved on the server
    }
    setMode('edit');
  };

  /** Editor → live: back to the theme this screen shows. */
  const goLive = async () => {
    localStorage.removeItem(DRAFT_KEY);
    setMode('live');
    setSelectedId(null);
    setHistory({ past: [], future: [] });
    const result = await fetchScreenTheme(screen);
    if (result?.record) showRecord(result.record);
    else {
      const cached = readJson(CACHE_KEY);
      if (cached?.widgets) applyLayout(cached);
      setShown(null);
      markClean();
    }
  };

  /** Open a server theme in the editor. */
  const editTheme = (theme) => {
    record(widgetsRef.current);
    applyLayout(theme.config);
    setEditing(metaOf(theme));
    markClean();
    setSelectedId(null);
  };

  /** The editor content was saved on the server as `record`. */
  const onSaved = (theme) => {
    setEditing(metaOf(theme));
    markClean();
    if (shown?.id === theme.id) setShown(metaOf(theme));
  };

  const onDeleted = (id) => {
    if (editing?.id === id) { setEditing(null); setSavedJson(UNSAVED); }
  };

  const changeScreen = (value) => {
    setScreenNumber(value);
    setScreen(value);
  };

  const getLayoutData = () => JSON.parse(currentJsonRef.current);
  const defaultLayoutData = () => layoutData({
    ...buildDefaultLayout(screenSize.w, screenSize.h), screenWidth: screenSize.w, screenHeight: screenSize.h,
  });

  /** Toolbar Save: straight to the server when possible, otherwise through the Themes window. */
  const quickSave = async () => {
    if (!editing?.id || !isAdmin()) { setThemesOpen(true); return false; }
    setSaving(true);
    try {
      onSaved(await saveLayout(editing.id, getLayoutData()));
      return true;
    } catch {
      setThemesOpen(true); // shows the sign-in or the error
      return false;
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => { localStorage.setItem(SNAP_KEY, String(snap)); }, [snap]);

  // ---------------------------------------------------------------- history (undo / redo)
  // Refs give the current values without putting side effects inside state updaters.
  const widgetsRef = useRef(widgets);
  widgetsRef.current = widgets;
  const historyRef = useRef(history);
  historyRef.current = history;

  const record = useCallback((previous) => {
    setHistory(h => ({ past: [...h.past, previous].slice(-HISTORY_LIMIT), future: [] }));
  }, []);

  /** Change widgets as one undoable step. */
  const commitWidgets = useCallback((updater) => {
    const prev = widgetsRef.current;
    record(prev);
    setWidgets(typeof updater === 'function' ? updater(prev) : updater);
  }, [record]);

  /** Change from the property panel: rapid edits (typing, sliders) are merged into one step. */
  const editWidgets = useCallback((updater) => {
    const prev = widgetsRef.current;
    const now = Date.now();
    if (now - lastRecord.current > 800) record(prev);
    lastRecord.current = now;
    setWidgets(updater(prev));
  }, [record]);

  const doUndo = useCallback(() => {
    const h = historyRef.current;
    if (!h.past.length) return;
    setHistory({ past: h.past.slice(0, -1), future: [widgetsRef.current, ...h.future].slice(0, HISTORY_LIMIT) });
    setWidgets(h.past[h.past.length - 1]);
  }, []);

  const doRedo = useCallback(() => {
    const h = historyRef.current;
    if (!h.future.length) return;
    setHistory({ past: [...h.past, widgetsRef.current].slice(-HISTORY_LIMIT), future: h.future.slice(1) });
    setWidgets(h.future[0]);
  }, []);

  // ---------------------------------------------------------------- widget operations
  const updateProps = (id, props) => editWidgets(ws => ws.map(w => (w.id === id ? { ...w, props } : w)));

  // Drag / resize: live updates, recorded once when the gesture ends
  const dragGeometry = (id, geometry) => {
    if (!pendingSnapshot.current) pendingSnapshot.current = widgetsRef.current;
    setWidgets(ws => ws.map(w => (w.id === id ? { ...w, props: { ...w.props, ...geometry } } : w)));
  };
  const endDrag = () => {
    if (pendingSnapshot.current) record(pendingSnapshot.current);
    pendingSnapshot.current = null;
  };

  const maxZ = () => widgets.reduce((m, w) => Math.max(m, w.zIndex || 1), 1);
  const minZ = () => widgets.reduce((m, w) => Math.min(m, w.zIndex || 1), 1);

  const addWidget = (type) => {
    const def = widgetDef(type);
    if (!def) return;
    const widget = { id: newId(), type, zIndex: maxZ() + 1, props: def.defaults(screenSize.w, screenSize.h) };
    commitWidgets(ws => [...ws, widget]);
    setSelectedId(widget.id);
  };

  const duplicate = (id) => {
    const source = widgets.find(w => w.id === id);
    if (!source) return;
    const offset = 24;
    const p = source.props;
    const props = source.type === 'line'
      ? { ...p, startX: p.startX + offset, startY: p.startY + offset, endX: p.endX + offset, endY: p.endY + offset }
      : { ...p, x: (p.x || 0) + offset, y: (p.y || 0) + offset };
    const copy = { ...source, id: newId(), zIndex: maxZ() + 1, props };
    commitWidgets(ws => [...ws, copy]);
    setSelectedId(copy.id);
  };

  const remove = (id) => {
    commitWidgets(ws => ws.filter(w => w.id !== id));
    setSelectedId(null);
  };

  const setZ = (id, z) => commitWidgets(ws => ws.map(w => (w.id === id ? { ...w, zIndex: z } : w)));

  const nudge = (id, dx, dy) => commitWidgets(ws => ws.map(w => {
    if (w.id !== id) return w;
    const p = w.props;
    if (w.type === 'line') return { ...w, props: { ...p, startX: p.startX + dx, startY: p.startY + dy, endX: p.endX + dx, endY: p.endY + dy } };
    return { ...w, props: { ...p, x: (p.x || 0) + dx, y: (p.y || 0) + dy } };
  }));

  // ---------------------------------------------------------------- keyboard shortcuts (edit mode)
  useEffect(() => {
    if (!editMode) return undefined;
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); return; }
      if (ctrl && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); doRedo(); return; }
      if (typing || selectedId == null) {
        if (e.key === 'Escape') setSelectedId(null);
        return;
      }
      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(selectedId); }
      else if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(selectedId); }
      else if (e.key === 'Escape') setSelectedId(null);
      else if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(selectedId, -step, 0); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); nudge(selectedId, step, 0); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); nudge(selectedId, 0, -step); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(selectedId, 0, step); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------------------------------------------------------------- live mode: menu button appears on mouse move
  useEffect(() => {
    if (editMode) return undefined;
    let timer;
    const show = () => {
      setMenuVisible(true);
      clearTimeout(timer);
      timer = setTimeout(() => setMenuVisible(false), 3000);
    };
    window.addEventListener('pointermove', show);
    window.addEventListener('pointerdown', show);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', show);
      window.removeEventListener('pointerdown', show);
    };
  }, [editMode]);

  // ---------------------------------------------------------------- live mode: first touch → full screen
  // Tablets / Android TVs opened in a normal browser tab (e.g. a home-screen shortcut over plain
  // http, which Chrome cannot install as a full-screen app). Touch only: mouse clicks on a PC don't.
  useEffect(() => {
    if (editMode) return undefined;
    if (window.BlitQSAndroid || window.BlitQSWindows) return undefined; // the BlitQS apps are already full screen
    const goFullscreen = (e) => {
      if (e.pointerType !== 'touch') return;
      window.removeEventListener('pointerdown', goFullscreen);
      const installed = window.matchMedia?.('(display-mode: fullscreen)').matches;
      const el = document.documentElement;
      if (installed || document.fullscreenElement || !el.requestFullscreen) return;
      el.requestFullscreen({ navigationUI: 'hide' }).catch(() => { /* refused by the browser */ });
    };
    window.addEventListener('pointerdown', goFullscreen);
    return () => window.removeEventListener('pointerdown', goFullscreen);
  }, [editMode]);

  // ---------------------------------------------------------------- emergency alerts (SSE)
  useEffect(() => {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
    const apiUrl = import.meta.env.VITE_API_URL || `http://${host}:3000`;
    let eventSource = null;
    let reconnectTimeout = null;
    let reconnectAttempts = 0;
    const maxReconnectDelay = 30000;

    const connect = () => {
      eventSource = new EventSource(`${apiUrl}/emergencyInfo/stream/updates`);
      eventSource.onopen = () => { reconnectAttempts = 0; };
      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'emergency-alert-trigger') setEmergencyAlert(data.alert);
          else if (data.type === 'emergency-alert-dismiss') setEmergencyAlert(null);
        } catch {
          // keepalive comments
        }
      };
      eventSource.onerror = () => {
        eventSource.close();
        reconnectAttempts++;
        const delay = Math.min(1000 * Math.pow(2, reconnectAttempts - 1), maxReconnectDelay);
        reconnectTimeout = setTimeout(connect, delay);
      };
    };
    connect();
    return () => {
      if (eventSource) eventSource.close();
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
    };
  }, []);

  // ---------------------------------------------------------------- file import / export
  const exportLayout = () => {
    const data = { version: 3, screenWidth: screenSize.w, screenHeight: screenSize.h, widgets, gridSize, cardProps, canvasBg };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `screen-layout-${screenSize.w}x${screenSize.h}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const loadDefault = () => {
    record(widgets);
    applyLayout({ ...buildDefaultLayout(screenSize.w, screenSize.h), screenWidth: screenSize.w, screenHeight: screenSize.h });
    setSelectedId(null);
  };

  /** Change the design resolution. With `rescale`, widgets keep their place relative to the screen. */
  const changeScreenSize = (w, h, rescale) => {
    w = Math.round(Math.max(320, Math.min(7680, Number(w) || 0)));
    h = Math.round(Math.max(240, Math.min(7680, Number(h) || 0)));
    if (w === screenSize.w && h === screenSize.h) return;
    if (rescale) {
      const sx = w / screenSize.w;
      const sy = h / screenSize.h;
      commitWidgets(ws => ws.map(widget => {
        const p = widget.props;
        if (widget.type === 'line') {
          return { ...widget, props: { ...p, startX: Math.round(p.startX * sx), startY: Math.round(p.startY * sy), endX: Math.round(p.endX * sx), endY: Math.round(p.endY * sy) } };
        }
        return { ...widget, props: { ...p, x: Math.round((p.x || 0) * sx), y: Math.round((p.y || 0) * sy), width: Math.round((p.width || 0) * sx), height: Math.round((p.height || 0) * sy) } };
      }));
    }
    setScreenSize({ w, h });
  };

  // ---------------------------------------------------------------- render
  const selected = widgets.find(w => w.id === selectedId) || null;
  const ctx = useMemo(() => ({ editMode, cardProps }), [editMode, cardProps]);
  const ordered = useMemo(() => [...widgets].sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1)), [widgets]);

  // Live: the design fills the window (uniform scale, centered).
  // Edit: a scaled preview between the toolbar and the property panel.
  const areaW = editMode ? win.w - EDITOR_PANEL_W - STAGE_MARGIN * 2 : win.w;
  const areaH = editMode ? win.h - EDITOR_TOOLBAR_H - STAGE_MARGIN * 2 : win.h;
  const scale = Math.max(0.05, Math.min(areaW / screenSize.w, areaH / screenSize.h));
  const offsetX = (editMode ? STAGE_MARGIN : 0) + (areaW - screenSize.w * scale) / 2;
  const offsetY = (editMode ? EDITOR_TOOLBAR_H + STAGE_MARGIN : 0) + (areaH - screenSize.h * scale) / 2;

  return (
    <div className={`ed-root ${editMode ? 'is-edit' : 'is-live'}`} style={{ backgroundColor: editMode ? undefined : canvasBg }}>
      {editMode && <div className="ed-stage" onPointerDown={() => setSelectedId(null)} />}
      <div
        className={`ed-canvas ${editMode ? 'is-edit' : ''}`}
        style={{
          width: screenSize.w,
          height: screenSize.h,
          backgroundColor: canvasBg,
          transform: `translate(${offsetX}px, ${offsetY}px) scale(${scale})`,
          '--ed-inv-scale': 1 / scale,
        }}
        onPointerDown={() => editMode && setSelectedId(null)}
      >
        {ordered.map(widget => {
          const def = widgetDef(widget.type);
          if (!def) return null;
          const zIndex = widget.zIndex || 1;

          if (def.unframed) {
            return (
              <div key={widget.id} onPointerDown={(e) => { if (editMode) { e.stopPropagation(); setSelectedId(widget.id); } }}>
                <LineWidget
                  {...widget.props}
                  zIndex={zIndex}
                  showPins={editMode}
                  scale={scale}
                  onDoubleClick={() => editMode && setSelectedId(widget.id)}
                  onMovePin={editMode ? (pin) => editWidgets(ws => ws.map(w => (w.id === widget.id ? { ...w, props: { ...w.props, ...pin } } : w))) : undefined}
                />
              </div>
            );
          }

          const p = widget.props;
          return (
            <WidgetFrame
              key={widget.id}
              geometry={{ x: p.x, y: p.y, width: p.width, height: p.height }}
              zIndex={zIndex}
              editMode={editMode}
              selected={editMode && widget.id === selectedId}
              snap={snap ? SNAP_STEP : 0}
              scale={scale}
              label={def.label}
              onSelect={() => setSelectedId(widget.id)}
              onChange={(geometry) => dragGeometry(widget.id, geometry)}
              onCommit={endDrag}
            >
              {def.render({ ...p, width: p.width, height: p.height }, ctx)}
            </WidgetFrame>
          );
        })}
      </div>

      {!editMode && showVersion && <div className="ed-version">{appBuild.label}</div>}

      {editMode && (
        <>
          <EditorToolbar
            onLive={goLive}
            onSaveAndLive={async () => { if (await quickSave()) goLive(); }}
            onAdd={addWidget}
            canUndo={history.past.length > 0}
            canRedo={history.future.length > 0}
            onUndo={doUndo}
            onRedo={doRedo}
            snap={snap}
            onToggleSnap={() => setSnap(s => !s)}
            onDefaultLayout={loadDefault}
            onExport={exportLayout}
            themeName={editing?.name || null}
            screenName={screen ? `Screen ${screen}` : 'All screens'}
            dirty={dirty}
            saving={saving}
            onSave={quickSave}
            onThemes={() => setThemesOpen(true)}
            onClear={() => { commitWidgets([]); setSelectedId(null); }}
            widgetCount={widgets.length}
            zoom={scale}
            screenSize={screenSize}
          />
          <PropertyPanel
            widget={selected}
            def={selected ? widgetDef(selected.type) : null}
            onChange={(props) => selected && updateProps(selected.id, props)}
            onDuplicate={() => selected && duplicate(selected.id)}
            onRemove={() => selected && remove(selected.id)}
            onFront={() => selected && setZ(selected.id, maxZ() + 1)}
            onBack={() => selected && setZ(selected.id, minZ() - 1)}
            onClose={() => setSelectedId(null)}
            screen={{
              canvasBg,
              onCanvasBg: setCanvasBg,
              width: screenSize.w,
              height: screenSize.h,
              onSize: changeScreenSize,
            }}
          />
          {themesOpen && (
            <ThemesDialog
              screen={screen}
              screenLocked={screenFromUrl()}
              onScreenChange={changeScreen}
              editing={editing}
              dirty={dirty}
              getData={getLayoutData}
              defaultLayout={defaultLayoutData}
              onEdit={editTheme}
              onSaved={onSaved}
              onEditingChanged={(theme) => setEditing(metaOf(theme))}
              onDeleted={onDeleted}
              onClose={() => setThemesOpen(false)}
            />
          )}
        </>
      )}

      {!editMode && (
        <button
          type="button"
          className={`ed-menu-btn ${menuVisible ? 'is-visible' : ''}`}
          onClick={enterEdit}
          title="Edit this screen"
          aria-label="Edit this screen"
        >
          ✎
        </button>
      )}

      {emergencyAlert && (
        <EmergencyAlertWidget alert={emergencyAlert} language={localStorage.getItem('ticketLanguage') || 'fr'} />
      )}
    </div>
  );
}

const AppWithTheme = () => (
  <ThemeProvider>
    <App />
  </ThemeProvider>
);

export default AppWithTheme;
