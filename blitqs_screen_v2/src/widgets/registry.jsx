import React from 'react';
import CardWidget from './CardWidget.jsx';
import ContainerWidget from './ContainerWidget.jsx';
import MediaPlayerWidget from './MediaPlayerWidget.jsx';
import CountersWidget from './CountersWidget.jsx';
import { ANNOUNCE_OPTIONS, CHIME_OPTIONS, voiceOptions, testAnnouncement, callText, resolveAnnounce } from '../utils/announce';
import WeatherWidget from './WeatherWidget.jsx';
import CallsWidget from './CallsWidget.jsx';
import { ClockWidget, ImageWidget, QueueStatsWidget } from './InfoWidgets.jsx';
import TextWidget from '../components/TextWidget.jsx';
import RectangleWidget from '../components/RectangleWidget.jsx';
import BreakingNewsWidget from '../components/BreakingNewsWidget.jsx';
import { LANG_OPTIONS } from '../utils/locale';

/*
 * Widget registry: one entry per widget type.
 *   label, icon, category  -> palette
 *   defaults(W, H)          -> props of a new widget (always x, y, width, height)
 *   render(props, ctx)      -> content, drawn inside a frame that handles position/size
 *   groups                  -> property panel sections; field types:
 *      text, textarea, number, range, color (allowAuto: null = theme), select, toggle, image
 *      `key` may be a path ('cardStyle.titleBg'); `showIf(props)` hides a field.
 * Saved layouts only store { id, type, zIndex, props }, so field names must stay stable.
 */

export const CATEGORIES = ['Tickets', 'Information', 'Media', 'Text & shapes', 'Classic'];

const DARK = { accent: '#0f5fbf', background: '#121a2b', surface: '#1b2540', text: '#ffffff', muted: '#94a3b8' };

const hasChime = (p) => ['chime', 'both'].includes(resolveAnnounce(p));
const hasVoice = (p) => ['voice', 'both'].includes(resolveAnnounce(p));

const langField = { key: 'lang', label: 'Language', type: 'select', options: LANG_OPTIONS };
const colorsGroup = (keys) => ({
  title: 'Colors',
  fields: keys.map(([key, label]) => ({ key, label, type: 'color' })),
});

export const WIDGETS = {
  // ------------------------------------------------------------------ Tickets
  calls: {
    label: 'Now serving',
    icon: '📣',
    category: 'Tickets',
    description: 'Latest called tickets with highlight and announcement (chime and/or voice)',
    defaults: (W, H) => ({ x: Math.round(W * 0.6), y: Math.round(H * 0.15), width: Math.round(W * 0.36), height: Math.round(H * 0.7),
      layout: 'hero', title: 'Appel en cours · Now serving', showTitle: true, maxItems: 6, showService: true, lang: 'fr',
      counterPrefix: '', accent: DARK.accent, background: DARK.background, surface: DARK.surface, textColor: DARK.text, mutedColor: DARK.muted,
      radius: 18, fontScale: 1, highlightSeconds: 8,
      announce: 'chime', chimeSound: 'twoTone', volume: 80, voiceName: '', voiceRepeat: 1, voiceLang: 'fr',
      voiceTemplate: 'Ticket numéro <T>, <C>', refreshInterval: 2000, screenId: '', emptyText: 'En attente du prochain appel' }),
    render: (p, ctx) => <CallsWidget {...p} editMode={ctx.editMode} />,
    groups: [
      { title: 'Content', fields: [
        { key: 'layout', label: 'Layout', type: 'select', options: [
          { value: 'hero', label: 'Latest call large + history' }, { value: 'list', label: 'List' }, { value: 'grid', label: 'Cards grid' }] },
        { key: 'showTitle', label: 'Show title', type: 'toggle' },
        { key: 'title', label: 'Title', type: 'text', showIf: p => p.showTitle },
        { key: 'maxItems', label: 'Calls shown', type: 'number', min: 1, max: 20 },
        { key: 'showService', label: 'Show service name', type: 'toggle' },
        { ...langField, label: 'Service language', showIf: p => p.showService },
        { key: 'counterPrefix', label: 'Counter prefix', type: 'text', placeholder: 'e.g. Guichet ', help: 'Added before the counter name (useful when counters are numbers).' },
        { key: 'emptyText', label: 'Text when no call', type: 'text' },
      ] },
      { title: 'New call', fields: [
        { key: 'highlightSeconds', label: 'Highlight (seconds)', type: 'number', min: 0, max: 60 },
      ] },
      { title: 'Announcement', fields: [
        { key: 'announce', label: 'Announcement', type: 'select', options: ANNOUNCE_OPTIONS,
          help: 'Played once for each new call (a recall is announced again).' },
        { key: 'chimeSound', label: 'Chime sound', type: 'select', options: CHIME_OPTIONS, showIf: p => hasChime(p) },
        { key: 'voiceTemplate', label: 'Text spoken', type: 'text', showIf: p => hasVoice(p), help: '<C> is replaced by the counter name and <T> by the ticket number, e.g. “Ticket numéro <T>, <C>”.' },
        { key: 'voiceLang', label: 'Voice language', type: 'select', options: LANG_OPTIONS, showIf: p => hasVoice(p) },
        { key: 'voiceName', label: 'Voice', type: 'select', options: () => voiceOptions(), showIf: p => hasVoice(p),
          help: 'Offline voices installed on this PC, spoken instantly (no file, no network). Add voices in Windows Settings > Time & language > Speech.' },
        { key: 'voiceRepeat', label: 'Say it', type: 'select', options: [{ value: 1, label: 'Once' }, { value: 2, label: 'Twice' }, { value: 3, label: '3 times' }], showIf: p => hasVoice(p) },
        { key: 'volume', label: 'Volume', type: 'range', min: 0, max: 100, step: 5, unit: '%', showIf: p => resolveAnnounce(p) !== 'none' },
        { key: '_test', label: 'Try it', type: 'action', buttonLabel: '▶ Test announcement', showIf: p => resolveAnnounce(p) !== 'none',
          run: (p) => testAnnouncement({
            mode: resolveAnnounce(p), chimeSound: p.chimeSound, volume: p.volume, voiceName: p.voiceName, repeat: p.voiceRepeat, lang: p.voiceLang,
            text: callText(p.voiceTemplate, { number: 42, counter: `${p.counterPrefix || ''}Guichet 3` }),
          }) },
      ] },
      colorsGroup([['accent', 'Accent (latest call)'], ['background', 'Background'], ['surface', 'Rows / cards'], ['textColor', 'Text'], ['mutedColor', 'Secondary text']]),
      { title: 'Style', fields: [
        { key: 'radius', label: 'Corner radius', type: 'range', min: 0, max: 48, unit: 'px' },
        { key: 'fontScale', label: 'Text size', type: 'range', min: 0.6, max: 1.6, step: 0.05, unit: '×' },
      ] },
      { title: 'Data', fields: [
        { key: 'refreshInterval', label: 'Refresh (ms)', type: 'number', min: 1000, step: 500 },
        { key: 'screenId', label: 'Screen filter', type: 'text', placeholder: 'empty = this display', help: 'Empty: calls of the counters that show on this display (its screen number). A number: that screen. "all": every call.' },
      ] },
    ],
  },

  counterBoard: {
    label: 'Counters',
    icon: '🗂️',
    category: 'Tickets',
    description: 'Each counter with its ticket being served, the next ticket it will call, or both',
    defaults: (W, H) => ({ x: Math.round(W * 0.05), y: Math.round(H * 0.15), width: Math.round(W * 0.5), height: Math.round(H * 0.4),
      show: 'current', layout: 'cards', title: '', showTitle: true, showSubtitle: false, counterPrefix: '', columns: 0, idleText: '—', lang: 'fr',
      accent: DARK.accent, background: DARK.background, cellBg: DARK.surface, textColor: DARK.text, mutedColor: DARK.muted,
      radius: 18, fontScale: 1, refreshInterval: 4000 }),
    render: (p, ctx) => <CountersWidget {...p} editMode={ctx.editMode} />,
    groups: [
      { title: 'Content', fields: [
        { key: 'show', label: 'Show', type: 'select', options: [
          { value: 'current', label: 'Ticket being served' },
          { value: 'next', label: 'Next ticket (forecast)' },
          { value: 'both', label: 'Both' },
        ], help: 'Next ticket = the waiting ticket this counter will call next.' },
        { key: 'layout', label: 'Display', type: 'select', options: [
          { value: 'cards', label: 'Cards' },
          { value: 'table', label: 'Table' },
        ] },
        { key: 'showTitle', label: 'Show title', type: 'toggle' },
        { key: 'title', label: 'Title', type: 'text', placeholder: 'Automatic', help: 'Empty = automatic title for the chosen content and language.', showIf: p => p.showTitle },
        { key: 'showSubtitle', label: 'Show explanation line', type: 'toggle' },
        { ...langField },
        { key: 'counterPrefix', label: 'Counter prefix', type: 'text', placeholder: 'e.g. Guichet ' },
        { key: 'columns', label: 'Columns', type: 'number', min: 0, max: 12, help: '0 = automatic', showIf: p => p.layout !== 'table' },
        { key: 'idleText', label: 'Text when no ticket is served', type: 'text', showIf: p => p.show !== 'next' },
      ] },
      colorsGroup([['accent', 'Accent (tickets)'], ['cellBg', 'Counter / row'], ['background', 'Background'], ['textColor', 'Text'], ['mutedColor', 'Secondary text']]),
      { title: 'Style', fields: [
        { key: 'radius', label: 'Corner radius', type: 'range', min: 0, max: 48, unit: 'px' },
        { key: 'fontScale', label: 'Text size', type: 'range', min: 0.6, max: 1.6, step: 0.05, unit: '×' },
        { key: 'refreshInterval', label: 'Refresh (ms)', type: 'number', min: 1000, step: 500 },
      ] },
    ],
  },

  queueStats: {
    label: 'Queue size',
    icon: '👥',
    category: 'Tickets',
    description: 'Number of people waiting',
    defaults: (W, H) => ({ x: Math.round(W * 0.05), y: Math.round(H * 0.6), width: Math.round(W * 0.2), height: Math.round(H * 0.2),
      label: 'Personnes en attente', servedLabel: 'Servis aujourd’hui', showServed: false,
      accent: DARK.accent, background: DARK.background, textColor: DARK.text, mutedColor: DARK.muted, radius: 18, fontScale: 1, refreshInterval: 5000 }),
    render: (p) => <QueueStatsWidget {...p} />,
    groups: [
      { title: 'Content', fields: [
        { key: 'label', label: 'Label', type: 'text' },
        { key: 'showServed', label: 'Also show served today', type: 'toggle' },
        { key: 'servedLabel', label: 'Served label', type: 'text', showIf: p => p.showServed },
      ] },
      colorsGroup([['accent', 'Accent bar'], ['background', 'Background'], ['textColor', 'Number'], ['mutedColor', 'Label']]),
      { title: 'Style', fields: [
        { key: 'radius', label: 'Corner radius', type: 'range', min: 0, max: 48, unit: 'px' },
        { key: 'fontScale', label: 'Text size', type: 'range', min: 0.6, max: 1.6, step: 0.05, unit: '×' },
      ] },
    ],
  },


  // ------------------------------------------------------------------ Information
  clock: {
    label: 'Clock',
    icon: '🕒',
    category: 'Information',
    description: 'Time and date in French, Malagasy or English',
    defaults: (W, H) => ({ x: Math.round(W * 0.72), y: Math.round(H * 0.02), width: Math.round(W * 0.25), height: Math.round(H * 0.1),
      lang: 'fr', showSeconds: false, hour12: false, showDate: true, dateStyle: 'long', align: 'right',
      color: '#ffffff', mutedColor: '#cbd5e1', background: 'transparent', radius: 0, fontScale: 1 }),
    render: (p) => <ClockWidget {...p} />,
    groups: [
      { title: 'Content', fields: [
        langField,
        { key: 'showSeconds', label: 'Show seconds', type: 'toggle' },
        { key: 'hour12', label: '12-hour clock', type: 'toggle' },
        { key: 'showDate', label: 'Show date', type: 'toggle' },
        { key: 'dateStyle', label: 'Date format', type: 'select', showIf: p => p.showDate, options: [
          { value: 'long', label: 'Vendredi 4 décembre 2026' }, { value: 'medium', label: 'Ven. 4 déc.' }, { value: 'short', label: '04/12/2026' }] },
        { key: 'align', label: 'Alignment', type: 'select', options: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }] },
      ] },
      { title: 'Style', fields: [
        { key: 'color', label: 'Time color', type: 'color' },
        { key: 'mutedColor', label: 'Date color', type: 'color' },
        { key: 'background', label: 'Background', type: 'color', allowTransparent: true },
        { key: 'radius', label: 'Corner radius', type: 'range', min: 0, max: 48, unit: 'px' },
        { key: 'fontScale', label: 'Text size', type: 'range', min: 0.5, max: 2, step: 0.05, unit: '×' },
      ] },
    ],
  },

  weather: {
    label: 'Weather',
    icon: '🌤️',
    category: 'Information',
    description: 'Current weather and the next days (Open-Meteo, needs Internet)',
    defaults: (W, H) => ({ x: Math.round(W * 0.6), y: Math.round(H * 0.05), width: Math.round(W * 0.35), height: Math.round(H * 0.25),
      city: 'Antananarivo', label: '', latitude: '', longitude: '', lang: 'fr', unit: 'C',
      showCity: true, showDetails: true, forecastDays: 3,
      background: DARK.background, textColor: DARK.text, mutedColor: DARK.muted, accent: DARK.accent,
      radius: 18, fontScale: 1, refreshMinutes: 15 }),
    render: (p, ctx) => <WeatherWidget {...p} editMode={ctx.editMode} />,
    groups: [
      { title: 'Location', fields: [
        { key: 'city', label: 'City', type: 'text', placeholder: 'e.g. Antananarivo, Toamasina…', help: 'Found automatically. Use latitude/longitude below for a precise place.' },
        { key: 'label', label: 'Name shown', type: 'text', placeholder: 'empty = city name' },
        { key: 'latitude', label: 'Latitude', type: 'text', placeholder: 'optional, e.g. -18.91' },
        { key: 'longitude', label: 'Longitude', type: 'text', placeholder: 'optional, e.g. 47.54' },
      ] },
      { title: 'Content', fields: [
        langField,
        { key: 'unit', label: 'Unit', type: 'select', options: [{ value: 'C', label: '°C' }, { value: 'F', label: '°F' }] },
        { key: 'showCity', label: 'Show place name', type: 'toggle' },
        { key: 'showDetails', label: 'Show min/max, humidity, wind', type: 'toggle' },
        { key: 'forecastDays', label: 'Next days', type: 'number', min: 0, max: 6, help: '0 = current weather only' },
        { key: 'refreshMinutes', label: 'Refresh (minutes)', type: 'number', min: 5, max: 120 },
      ] },
      colorsGroup([['background', 'Background'], ['textColor', 'Text'], ['mutedColor', 'Secondary text'], ['accent', 'Separator']]),
      { title: 'Style', fields: [
        { key: 'radius', label: 'Corner radius', type: 'range', min: 0, max: 48, unit: 'px' },
        { key: 'fontScale', label: 'Text size', type: 'range', min: 0.6, max: 1.6, step: 0.05, unit: '×' },
      ] },
    ],
  },

  breakingNews: {
    label: 'News ticker',
    icon: '📰',
    category: 'Information',
    description: 'Breaking news from the admin, fading or scrolling',
    defaults: (W, H) => ({ x: 0, y: H - Math.round(H * 0.06), width: W, height: Math.round(H * 0.06),
      mode: 'scroll', speed: 120, badgeText: '', refreshInterval: 15000, background: 'rgba(8, 12, 24, 0.92)',
      titleBg: '#e50914', titleColor: '#ffffff', contentColor: '#ffffff', titleFontSize: 22, contentFontSize: 24 }),
    render: (p) => <BreakingNewsWidget {...p} fixed={false} />,
    groups: [
      { title: 'Content', fields: [
        { key: 'mode', label: 'Animation', type: 'select', options: [{ value: 'scroll', label: 'Scrolling ticker' }, { value: 'fade', label: 'One message at a time' }] },
        { key: 'speed', label: 'Scroll speed', type: 'range', min: 40, max: 400, step: 10, unit: 'px/s', showIf: p => p.mode === 'scroll' },
        { key: 'badgeText', label: 'Badge text', type: 'text', placeholder: 'empty = news title', help: 'Fixed label, e.g. "Info" or "Actualités".' },
      ] },
      { title: 'Style', fields: [
        { key: 'background', label: 'Background', type: 'color' },
        { key: 'titleBg', label: 'Badge background', type: 'color' },
        { key: 'titleColor', label: 'Badge text', type: 'color' },
        { key: 'contentColor', label: 'Text', type: 'color' },
        { key: 'titleFontSize', label: 'Badge size', type: 'number', min: 10, max: 80, unit: 'px' },
        { key: 'contentFontSize', label: 'Text size', type: 'number', min: 10, max: 80, unit: 'px' },
      ] },
    ],
  },

  // ------------------------------------------------------------------ Media
  media: {
    label: 'Video & image playlist',
    icon: '🎬',
    category: 'Media',
    description: 'Plays the Media library in a loop',
    defaults: (W, H) => ({ x: Math.round(W * 0.03), y: Math.round(H * 0.15), width: Math.round(W * 0.55), height: Math.round(H * 0.7),
      src: '', type: 'image', autoPlay: true, loop: true, controls: false, playlistMode: true, slideInterval: 10000,
      muted: true, volume: 70, duckOnCall: true, duckVolume: 10 }),
    render: (p) => <MediaPlayerWidget {...p} />,
    groups: [
      { title: 'Content', fields: [
        { key: 'playlistMode', label: 'Play the whole Media library', type: 'toggle' },
        { key: 'src', label: 'Single file', type: 'image', showIf: p => !p.playlistMode, help: 'Image or video URL / path.' },
        { key: 'type', label: 'File type', type: 'select', showIf: p => !p.playlistMode, options: [{ value: 'image', label: 'Image' }, { value: 'video', label: 'Video' }] },
        { key: 'slideInterval', label: 'Image duration (ms)', type: 'number', min: 1000, step: 1000 },
        { key: 'loop', label: 'Loop', type: 'toggle', help: 'Repeat a single video (a playlist always loops).' },
        { key: 'controls', label: 'Show video controls', type: 'toggle' },
      ] },
      { title: 'Video sound', fields: [
        { key: 'muted', label: 'Mute videos', type: 'toggle' },
        { key: 'volume', label: 'Volume', type: 'range', min: 0, max: 100, step: 5, unit: '%', showIf: p => p.muted === false },
        { key: 'duckOnCall', label: 'Lower during call announcements', type: 'toggle', showIf: p => p.muted === false,
          help: 'While the Now serving widget announces a call (chime / voice), the video sound is turned down, then restored.' },
        { key: 'duckVolume', label: 'Volume during announcements', type: 'range', min: 0, max: 100, step: 5, unit: '%', showIf: p => p.muted === false && p.duckOnCall !== false },
      ] },
    ],
  },

  image: {
    label: 'Image / logo',
    icon: '🖼️',
    category: 'Media',
    description: 'A fixed image, e.g. the company logo',
    defaults: (W, H) => ({ x: Math.round(W * 0.02), y: Math.round(H * 0.015), width: Math.round(H * 0.09), height: Math.round(H * 0.09),
      src: '', fit: 'contain', background: 'transparent', radius: 0, padding: 0, opacity: 1 }),
    render: (p, ctx) => <ImageWidget {...p} editMode={ctx.editMode} />,
    groups: [
      { title: 'Image', fields: [
        { key: 'src', label: 'Image', type: 'image' },
        { key: 'fit', label: 'Fit', type: 'select', options: [{ value: 'contain', label: 'Whole image' }, { value: 'cover', label: 'Fill (crop)' }] },
      ] },
      { title: 'Style', fields: [
        { key: 'background', label: 'Background', type: 'color', allowTransparent: true },
        { key: 'padding', label: 'Padding', type: 'range', min: 0, max: 60, unit: 'px' },
        { key: 'radius', label: 'Corner radius', type: 'range', min: 0, max: 200, unit: 'px' },
        { key: 'opacity', label: 'Opacity', type: 'range', min: 0.1, max: 1, step: 0.05 },
      ] },
    ],
  },

  // ------------------------------------------------------------------ Text & shapes
  text: {
    label: 'Text',
    icon: '🔤',
    category: 'Text & shapes',
    description: 'Text with variables: [company_name], [time], [date_long]…',
    defaults: (W, H) => ({ x: Math.round(W * 0.3), y: Math.round(H * 0.3), width: Math.round(W * 0.3), height: Math.round(H * 0.1),
      text: 'Votre texte', fontSize: 40, fontFamily: "'Segoe UI', Arial, sans-serif", fontWeight: 700, italic: false,
      fontColor: '#ffffff', bgColor1: '#0f5fbf', bgColor2: '#0b2a5b', bgAlpha1: 1, bgAlpha2: 1, transparentBg: true,
      align: 'center', verticalAlign: 'center', padding: 8, letterSpacing: 0, lineHeight: 1.2, uppercase: false, textShadow: false, lang: 'fr',
      orientation: 'horizontal', borderStyle: 'none', borderColor: '#ffffff', borderThickness: 0, borderRadius: 8,
      boxShadow: '0 2px 8px rgba(0,0,0,0.2)', snapToGrid: false }),
    render: (p) => <TextWidget {...p} />,
    groups: [
      { title: 'Text', fields: [
        { key: 'text', label: 'Text', type: 'textarea', help: 'Variables: [company_name] [company_location] [app_name] [app_version] [app_build] [time] [time_short] [date] [date_long] [day] [month] [year]' },
        langField,
        { key: 'fontSize', label: 'Size', type: 'number', min: 8, max: 300, unit: 'px' },
        { key: 'fontWeight', label: 'Weight', type: 'select', options: [
          { value: 400, label: 'Regular' }, { value: 500, label: 'Medium' }, { value: 600, label: 'Semibold' }, { value: 700, label: 'Bold' }, { value: 800, label: 'Extra bold' }] },
        { key: 'fontFamily', label: 'Font', type: 'select', options: [
          { value: "'Segoe UI', Arial, sans-serif", label: 'Segoe UI' }, { value: 'Arial, sans-serif', label: 'Arial' },
          { value: 'Verdana, sans-serif', label: 'Verdana' }, { value: "'Trebuchet MS', sans-serif", label: 'Trebuchet MS' },
          { value: 'Georgia, serif', label: 'Georgia' }, { value: "'Courier New', monospace", label: 'Courier New' }] },
        { key: 'italic', label: 'Italic', type: 'toggle' },
        { key: 'uppercase', label: 'Uppercase', type: 'toggle' },
        { key: 'fontColor', label: 'Color', type: 'color', allowAuto: true },
      ] },
      { title: 'Layout', fields: [
        { key: 'align', label: 'Horizontal', type: 'select', options: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }] },
        { key: 'verticalAlign', label: 'Vertical', type: 'select', options: [{ value: 'top', label: 'Top' }, { value: 'center', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }] },
        { key: 'padding', label: 'Padding', type: 'range', min: 0, max: 80, unit: 'px' },
        { key: 'letterSpacing', label: 'Letter spacing', type: 'range', min: -2, max: 20, step: 0.5, unit: 'px' },
        { key: 'lineHeight', label: 'Line height', type: 'range', min: 0.8, max: 2, step: 0.05 },
        { key: 'textShadow', label: 'Text shadow', type: 'toggle' },
        { key: 'orientation', label: 'Orientation', type: 'select', options: [{ value: 'horizontal', label: 'Horizontal' }, { value: 'vertical', label: 'Vertical' }] },
      ] },
      { title: 'Background', fields: [
        { key: 'transparentBg', label: 'Transparent', type: 'toggle' },
        { key: 'bgColor1', label: 'Gradient start', type: 'color', allowAuto: true, showIf: p => !p.transparentBg },
        { key: 'bgColor2', label: 'Gradient end', type: 'color', allowAuto: true, showIf: p => !p.transparentBg },
        { key: 'borderRadius', label: 'Corner radius', type: 'range', min: 0, max: 80, unit: 'px', showIf: p => !p.transparentBg },
        { key: 'borderThickness', label: 'Border', type: 'range', min: 0, max: 20, unit: 'px' },
        { key: 'borderStyle', label: 'Border style', type: 'select', showIf: p => p.borderThickness > 0, options: [
          { value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }, { value: 'dotted', label: 'Dotted' }] },
        { key: 'borderColor', label: 'Border color', type: 'color', showIf: p => p.borderThickness > 0 },
      ] },
    ],
  },

  rectangle: {
    label: 'Shape / panel',
    icon: '▭',
    category: 'Text & shapes',
    description: 'Colored panel or gradient band',
    defaults: (W, H) => ({ x: Math.round(W * 0.3), y: Math.round(H * 0.3), width: Math.round(W * 0.25), height: Math.round(H * 0.2),
      bgColor1: '#0b2a5b', bgAlpha1: 1, bgColor2: '#0f5fbf', bgAlpha2: 1, bgColor3: '#0f5fbf', bgAlpha3: 1, gradientAngle: 90,
      borderColor: '#ffffff', borderAlpha: 0, borderThickness: 0, borderRadius: 18 }),
    render: (p) => <RectangleWidget {...p} x={0} y={0} showGrip={false} />,
    groups: [
      { title: 'Fill', fields: [
        { key: 'bgColor1', label: 'Color 1', type: 'color', allowAuto: true },
        { key: 'bgAlpha1', label: 'Opacity 1', type: 'range', min: 0, max: 1, step: 0.05 },
        { key: 'bgColor2', label: 'Color 2', type: 'color', allowAuto: true },
        { key: 'bgAlpha2', label: 'Opacity 2', type: 'range', min: 0, max: 1, step: 0.05 },
        { key: 'bgColor3', label: 'Color 3', type: 'color', allowAuto: true },
        { key: 'bgAlpha3', label: 'Opacity 3', type: 'range', min: 0, max: 1, step: 0.05 },
        { key: 'gradientAngle', label: 'Gradient angle', type: 'range', min: 0, max: 360, unit: '°' },
      ] },
      { title: 'Border', fields: [
        { key: 'borderRadius', label: 'Corner radius', type: 'range', min: 0, max: 200, unit: 'px' },
        { key: 'borderThickness', label: 'Thickness', type: 'range', min: 0, max: 30, unit: 'px' },
        { key: 'borderColor', label: 'Color', type: 'color', showIf: p => p.borderThickness > 0 },
        { key: 'borderAlpha', label: 'Opacity', type: 'range', min: 0, max: 1, step: 0.05, showIf: p => p.borderThickness > 0 },
      ] },
    ],
  },

  // Lines are drawn from start/end points; they are positioned by their own pins, not the frame
  line: {
    label: 'Line',
    icon: '➖',
    category: 'Text & shapes',
    description: 'Separator line',
    unframed: true,
    defaults: (W, H) => ({ borderColor: '#ffffff', borderStyle: 'solid', borderThickness: 3,
      startX: Math.round(W * 0.3), startY: Math.round(H * 0.5), endX: Math.round(W * 0.6), endY: Math.round(H * 0.5) }),
    groups: [
      { title: 'Line', fields: [
        { key: 'borderColor', label: 'Color', type: 'color', allowAuto: true },
        { key: 'borderStyle', label: 'Style', type: 'select', options: [
          { value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }, { value: 'dotted', label: 'Dotted' }, { value: 'double', label: 'Double' }] },
        { key: 'borderThickness', label: 'Thickness', type: 'range', min: 1, max: 20, unit: 'px' },
        { key: 'startX', label: 'Start X', type: 'number', unit: 'px' },
        { key: 'startY', label: 'Start Y', type: 'number', unit: 'px' },
        { key: 'endX', label: 'End X', type: 'number', unit: 'px' },
        { key: 'endY', label: 'End Y', type: 'number', unit: 'px' },
      ] },
    ],
  },

  // ------------------------------------------------------------------ Classic (kept for existing layouts)
  container: {
    label: 'Ticket row (classic)',
    icon: '🎫',
    category: 'Classic',
    description: 'Older called-tickets strip with simple cards',
    defaults: (W, H) => ({ x: Math.round(W * 0.1), y: Math.round(H * 0.2), width: Math.round(W * 0.5), height: Math.round(H * 0.25),
      border: '2px solid #1976d2', borderRadius: 16, background: '#f0f4ff', gap: 16, padding: 16, maxCardCount: 4,
      direction: 'horizontal', refreshInterval: 3000, screenId: '' }),
    render: (p, ctx) => <ContainerWidget {...p} x={0} y={0} cardProps={p.cardStyle || ctx.cardProps} />,
    groups: [
      { title: 'Layout', fields: [
        { key: 'direction', label: 'Direction', type: 'select', options: [{ value: 'horizontal', label: 'Horizontal' }, { value: 'vertical', label: 'Vertical' }] },
        { key: 'maxCardCount', label: 'Cards', type: 'number', min: 1, max: 20 },
        { key: 'gap', label: 'Gap', type: 'range', min: 0, max: 60, unit: 'px' },
        { key: 'padding', label: 'Padding', type: 'range', min: 0, max: 60, unit: 'px' },
        { key: 'borderRadius', label: 'Corner radius', type: 'range', min: 0, max: 48, unit: 'px' },
        { key: 'background', label: 'Background', type: 'color' },
        { key: 'border', label: 'Border (CSS)', type: 'text' },
      ] },
      { title: 'Card style', fields: [
        { key: 'cardStyle.titleBg', label: 'Counter band', type: 'color', allowAuto: true },
        { key: 'cardStyle.titleFg', label: 'Counter text', type: 'color' },
        { key: 'cardStyle.titleSize', label: 'Counter size', type: 'number', min: 8, max: 80, unit: 'px' },
        { key: 'cardStyle.contentBg', label: 'Number background', type: 'color', allowAuto: true },
        { key: 'cardStyle.contentFg', label: 'Number color', type: 'color', allowAuto: true },
        { key: 'cardStyle.contentSize', label: 'Number size', type: 'number', min: 10, max: 200, unit: 'px' },
        { key: 'cardStyle.borderRadius', label: 'Card radius', type: 'range', min: 0, max: 40, unit: 'px' },
      ] },
      { title: 'Data', fields: [
        { key: 'refreshInterval', label: 'Refresh (ms)', type: 'number', min: 1000, step: 500 },
        { key: 'screenId', label: 'Screen filter', type: 'text', placeholder: 'empty = this display', help: 'Empty: calls for the screen number of this display. A number: that screen. "all": every call.' },
      ] },
    ],
  },

  card: {
    label: 'Static card',
    icon: '🃏',
    category: 'Classic',
    description: 'Fixed counter / number card',
    defaults: (W, H) => ({ x: Math.round(W * 0.4), y: Math.round(H * 0.4), width: 260, height: 160,
      title: 'Guichet 1', ticketNumber: 42, borderStyle: 'none', boxShadow: '0 6px 18px rgba(0,0,0,0.35)', borderRadius: 14,
      titleBg: '#0f5fbf', titleFg: '#ffffff', titleSize: 24, titleFont: "'Segoe UI', Arial, sans-serif", titleAlignH: 'center', titleAlignV: 'center', titlePadding: '8px 14px',
      contentBg: '#ffffff', contentFg: '#0f172a', contentSize: 64, contentFont: "'Segoe UI', Arial, sans-serif", contentAlignH: 'center', contentAlignV: 'center', contentPadding: '4px' }),
    render: (p) => <CardWidget {...p} width="100%" height="100%" />,
    groups: [
      { title: 'Content', fields: [
        { key: 'title', label: 'Counter', type: 'text' },
        { key: 'ticketNumber', label: 'Number', type: 'text' },
      ] },
      { title: 'Style', fields: [
        { key: 'titleBg', label: 'Band color', type: 'color', allowAuto: true },
        { key: 'titleFg', label: 'Band text', type: 'color' },
        { key: 'titleSize', label: 'Band text size', type: 'number', min: 8, max: 80, unit: 'px' },
        { key: 'contentBg', label: 'Background', type: 'color', allowAuto: true },
        { key: 'contentFg', label: 'Number color', type: 'color', allowAuto: true },
        { key: 'contentSize', label: 'Number size', type: 'number', min: 10, max: 200, unit: 'px' },
        { key: 'borderRadius', label: 'Corner radius', type: 'range', min: 0, max: 40, unit: 'px' },
      ] },
    ],
  },
};

export const widgetDef = (type) => WIDGETS[type] || null;

/** Read a field value, supporting 'a.b' paths. */
export const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

/** Return a copy of obj with the 'a.b' path set. */
export const setPath = (obj, path, value) => {
  const [head, ...rest] = path.split('.');
  if (!rest.length) return { ...obj, [head]: value };
  return { ...obj, [head]: setPath(obj?.[head] || {}, rest.join('.'), value) };
};
