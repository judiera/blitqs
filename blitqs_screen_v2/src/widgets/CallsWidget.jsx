import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePolling, useServiceTitles, serviceTitle } from '../utils/usePolling';
import { announceCall, callText, resolveAnnounce } from '../utils/announce';
import { ticketLabel, spokenNumber } from '../utils/ticketLabel';
import { callsFilter } from '../utils/layoutsApi';
import './CallsWidget.css';

/*
 * "Now serving": the latest calls from /display/tickets/assigned.
 * The API only returns tickets while they are being shown (a few seconds), so the history is
 * kept here. A recall of the same ticket (new showTime) counts as a new call.
 */
const callKey = (t) => `${t.id}@${t.showTime || t.updatedAt || ''}`;

/** Prefixed numbers ("VIP123") are wider: shrink the big ones so they stay inside the widget. */
const fitNumber = (label, base) => {
  const len = String(label ?? '').length;
  return len > 4 ? { fontSize: `calc(var(--cw-unit) * ${(base * 4 / len).toFixed(1)})` } : undefined;
};

export default function CallsWidget({
  width = 600,
  height = 600,
  layout = 'hero',            // 'hero' | 'list' | 'grid'
  title = 'Appel en cours · Now serving',
  showTitle = true,
  maxItems = 6,
  showService = true,
  lang = 'fr',
  counterPrefix = '',          // e.g. "Guichet " when counter names are plain numbers
  accent = '#0f5fbf',
  background = '#121a2b',
  surface = '#1b2540',
  textColor = '#ffffff',
  mutedColor = '#94a3b8',
  radius = 18,
  fontScale = 1,
  highlightSeconds = 8,
  announce,                    // 'none' | 'chime' | 'voice' | 'both' (older layouts: chime / voice switches)
  chime = true,
  voice = false,
  chimeSound = 'twoTone',
  volume = 80,
  voiceName = '',              // offline voice installed on the PC; '' = automatic for voiceLang
  voiceRepeat = 1,
  voiceLang = 'fr',
  voiceTemplate = 'Ticket numéro <T>, <C>',
  refreshInterval = 2000,
  screenId = '',
  emptyText = 'En attente du prochain appel',
  editMode = false,
}) {
  const filter = callsFilter(screenId); // calls of this display's counters (see counters' screens)
  const { data } = usePolling('/display/tickets/assigned', refreshInterval, filter ? { limit: 50, screenId: filter } : { limit: 50 });
  const services = useServiceTitles();
  const [history, setHistory] = useState([]);
  const [now, setNow] = useState(() => Date.now());
  const firstLoad = useRef(true);

  // Merge newly called tickets into the history (newest first)
  useEffect(() => {
    const tickets = data?.tickets;
    if (!Array.isArray(tickets)) return;
    setHistory(prev => {
      const known = new Set(prev.map(c => c.key));
      const fresh = tickets
        .filter(t => !known.has(callKey(t)))
        .map(t => ({
          key: callKey(t),
          id: t.id,
          number: ticketLabel(t),
          counter: t.counterName || '',
          serviceID: t.serviceID,
          at: Date.parse(t.showTime || t.updatedAt || '') || Date.now(),
          isNew: !firstLoad.current,
        }))
        .sort((a, b) => b.at - a.at);
      if (!fresh.length) return prev;
      // Drop older entries of the same ticket (a recall moves it to the top)
      const freshIds = new Set(fresh.map(c => c.id));
      return [...fresh, ...prev.filter(c => !freshIds.has(c.id))].slice(0, Math.max(1, maxItems));
    });
    firstLoad.current = false;
  }, [data, maxItems]);

  // Announce new calls (once per call, across widgets)
  const mode = resolveAnnounce({ announce, chime, voice });
  useEffect(() => {
    history.filter(c => c.isNew).forEach(c => {
      announceCall(c.key, {
        mode: editMode ? 'none' : mode,
        chimeSound,
        volume,
        voiceName,
        repeat: voiceRepeat,
        lang: voiceLang,
        text: callText(voiceTemplate, { number: spokenNumber(c.number), counter: `${counterPrefix}${c.counter}` }),
      });
    });
  }, [history, mode, chimeSound, volume, voiceName, voiceRepeat, voiceLang, voiceTemplate, counterPrefix, editMode]);

  // Re-render once per second while something is highlighted
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Demo content while editing, so the design can be seen without real calls
  const items = history.length || !editMode ? history : [
    { key: 'd1', number: 42, counter: '3', serviceID: null, at: now, isNew: true },
    { key: 'd2', number: 41, counter: '1', serviceID: null, at: now - 60000 },
    { key: 'd3', number: 17, counter: '2', serviceID: null, at: now - 120000 },
  ];

  const highlighted = (c) => c.isNew && now - c.at < highlightSeconds * 1000;
  const counterLabel = (c) => `${counterPrefix}${c.counter}`;
  const svc = (c) => (showService ? serviceTitle(services[c.serviceID], lang) : '');

  const unit = Math.min(width, height) / 100 * fontScale;
  const style = {
    '--cw-accent': accent,
    '--cw-bg': background,
    '--cw-surface': surface,
    '--cw-text': textColor,
    '--cw-muted': mutedColor,
    '--cw-radius': `${radius}px`,
    '--cw-unit': `${unit}px`,
    width,
    height,
  };

  const [latest, ...allOlder] = items;

  // Hero: number and counter side by side; when they don't fit (long prefixed number and/or long
  // counter name, e.g. "ABC780" ➜ "service client 12"), stack them. Measured before paint.
  const heroRef = useRef(null);
  const [stacked, setStacked] = useState(false);
  const heroKey = latest ? `${latest.key}|${latest.number}|${latest.counter}` : '';
  useLayoutEffect(() => { setStacked(false); }, [heroKey, width, height, fontScale, counterPrefix]);
  useLayoutEffect(() => {
    const hero = heroRef.current;
    if (stacked || !hero) return;
    const counter = hero.querySelector('.cw-hero-counter');
    const lineH = counter ? parseFloat(getComputedStyle(counter).lineHeight) || 0 : 0;
    const wraps = counter && lineH && counter.getBoundingClientRect().height > lineH * 1.5;
    if (wraps || hero.scrollWidth > hero.clientWidth + 1) setStacked(true);
  });
  // Hero layout: only show history rows that fit completely below the hero block
  // (sizes mirror CallsWidget.css: padding 3u, gaps 2.4u, title 5u, hero flex-basis 46%, row ≈ 13.7u + 1.6u gap)
  const padding = unit * 3 * 2;
  const titleH = showTitle && title ? unit * 5 * 1.5 + unit * 2.4 : 0;
  const heroH = (height - padding) * 0.46 + unit * 2.4;
  const rowH = unit * 15.3;
  const fitRows = Math.max(0, Math.floor((height - padding - titleH - heroH + unit * 1.6) / rowH));
  const older = layout === 'hero' ? allOlder.slice(0, fitRows) : allOlder;

  return (
    <div className={`cw cw--${layout}`} style={style}>
      {showTitle && title && <div className="cw-title">{title}</div>}

      {!items.length && (
        <div className="cw-empty">{emptyText}</div>
      )}

      {layout === 'hero' && latest && (
        <>
          <div ref={heroRef} className={`cw-hero ${stacked ? 'is-stacked' : ''} ${highlighted(latest) ? 'is-new' : ''}`} key={latest.key}>
            <div className="cw-hero-number" style={fitNumber(latest.number, 26)}>{latest.number}</div>
            <div className="cw-hero-side">
              <div className="cw-hero-arrow" aria-hidden="true">➜</div>
              <div className="cw-hero-counter">{counterLabel(latest)}</div>
              {svc(latest) && <div className="cw-hero-service">{svc(latest)}</div>}
            </div>
          </div>
          {older.length > 0 && (
            <ul className="cw-history">
              {older.map(c => (
                <li key={c.key} className="cw-row">
                  <span className="cw-row-number">{c.number}</span>
                  <span className="cw-row-counter">{counterLabel(c)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {layout === 'list' && items.length > 0 && (
        <ul className="cw-list">
          {items.map((c, i) => (
            <li key={c.key} className={`cw-row ${i === 0 ? 'is-latest' : ''} ${highlighted(c) ? 'is-new' : ''}`}>
              <span className="cw-row-number">{c.number}</span>
              <span className="cw-row-main">
                <span className="cw-row-counter">{counterLabel(c)}</span>
                {svc(c) && <span className="cw-row-service">{svc(c)}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}

      {layout === 'grid' && items.length > 0 && (
        <div className="cw-grid">
          {items.map((c, i) => (
            <div key={c.key} className={`cw-card ${i === 0 ? 'is-latest' : ''} ${highlighted(c) ? 'is-new' : ''}`}>
              <div className="cw-card-counter">{counterLabel(c)}</div>
              <div className="cw-card-number" style={fitNumber(c.number, 12)}>{c.number}</div>
              {svc(c) && <div className="cw-card-service">{svc(c)}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
