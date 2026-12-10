/*
 * Default display-screen layout, computed for the actual screen size.
 * Used on first start (nothing saved yet) and from "Default layout" in the editor.
 *
 * Landscape:                          Portrait:
 *  ┌───────── header + clock ─────┐    ┌──── header ────┐
 *  │ media        │ now serving   │    │  now serving   │
 *  │ (playlist)   │ (latest+list) │    ├────────┬───────┤
 *  │              ├───────────────┤    │ media  │ queue │
 *  │              │ queue size    │    │        │       │
 *  └──────── news ticker ─────────┘    └── news ticker ─┘
 * Widget positions are absolute pixels, so the layout is rebuilt per resolution.
 */
import { WIDGETS } from '../widgets/registry.jsx';

let seq = 0;
const nextId = () => Date.now() + (seq++) / 1000;

const make = (type, W, H, overrides) => ({
  id: nextId(),
  type,
  zIndex: 2,
  props: { ...WIDGETS[type].defaults(W, H), ...overrides },
});

export function buildDefaultLayout(screenWidth = window.innerWidth, screenHeight = window.innerHeight) {
  const W = Math.max(640, Math.round(screenWidth));
  const H = Math.max(480, Math.round(screenHeight));
  const portrait = H > W;
  const unit = Math.min(W, H) / 1080;
  const m = Math.round(24 * unit);

  const headerH = Math.round(H * (portrait ? 0.08 : 0.12));
  const tickerH = Math.max(40, Math.round(H * (portrait ? 0.045 : 0.065)));
  const top = headerH + m;
  const bottom = H - tickerH - m;

  const widgets = [];

  // Header band, company / branch, clock
  widgets.push({ ...make('rectangle', W, H, {
    x: 0, y: 0, width: W, height: headerH,
    bgColor1: '#0b2a5b', bgColor2: '#0f5fbf', bgColor3: '#0f5fbf', gradientAngle: 90, borderRadius: 0, borderThickness: 0, borderAlpha: 0,
  }), zIndex: 1 });
  const nameW = Math.round(W * (portrait ? 0.62 : 0.55));
  widgets.push(make('text', W, H, {
    x: m, y: Math.round(headerH * 0.1), width: nameW, height: Math.round(headerH * 0.52),
    text: '[company_name]', fontSize: Math.round(headerH * 0.34), fontWeight: 700, align: 'left', verticalAlign: 'bottom', padding: 0, transparentBg: true,
  }));
  widgets.push(make('text', W, H, {
    x: m, y: Math.round(headerH * 0.62), width: nameW, height: Math.round(headerH * 0.3),
    text: '[company_location]', fontSize: Math.round(headerH * 0.19), fontWeight: 400, align: 'left', verticalAlign: 'top', padding: 0,
    fontColor: '#cbd5e1', transparentBg: true,
  }));
  const clockW = Math.round(W * (portrait ? 0.34 : 0.28));
  widgets.push(make('clock', W, H, {
    x: W - clockW - m, y: Math.round(headerH * 0.08), width: clockW, height: Math.round(headerH * 0.84),
    align: 'right', lang: 'fr', dateStyle: portrait ? 'medium' : 'long',
  }));

  if (portrait) {
    const callsH = Math.round((bottom - top) * 0.58);
    widgets.push(make('calls', W, H, { x: m, y: top, width: W - 2 * m, height: callsH, maxItems: 5 }));
    const lowerY = top + callsH + m;
    const lowerH = bottom - lowerY;
    const queueW = Math.round((W - 3 * m) * 0.32);
    widgets.push(make('media', W, H, { x: m, y: lowerY, width: W - 3 * m - queueW, height: lowerH }));
    widgets.push(make('queueStats', W, H, { x: W - m - queueW, y: lowerY, width: queueW, height: lowerH }));
  } else {
    const colW = Math.round(W * 0.36);
    const colX = W - colW - m;
    const queueH = Math.round((bottom - top) * 0.24);
    widgets.push(make('media', W, H, { x: m, y: top, width: colX - 2 * m, height: bottom - top }));
    widgets.push(make('calls', W, H, { x: colX, y: top, width: colW, height: bottom - top - queueH - m, maxItems: 5 }));
    widgets.push(make('queueStats', W, H, { x: colX, y: bottom - queueH, width: colW, height: queueH }));
  }

  widgets.push({ ...make('breakingNews', W, H, {
    x: 0, y: H - tickerH, width: W, height: tickerH,
    titleFontSize: Math.max(14, Math.round(tickerH * 0.36)), contentFontSize: Math.max(14, Math.round(tickerH * 0.42)),
    badgeText: 'Info',
  }), zIndex: 4 });

  return { widgets, gridSize: 10, canvasBg: '#0d1220', builtFor: { width: W, height: H } };
}
