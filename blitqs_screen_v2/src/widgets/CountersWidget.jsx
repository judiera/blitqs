import React, { useEffect, useRef, useState } from 'react';
import { usePolling } from '../utils/usePolling';
import './CountersWidget.css';
import { ticketLabel } from '../utils/ticketLabel';

/*
 * Counters: for every counter, the ticket being served now, the next ticket it will call, or both.
 * Replaces the former "Counter board" and "Next tickets per counter" (forecast) widgets.
 *
 * Data: /tickets/counterForecastPublic (backend helpers/counterForecast.js). The "next" ticket is
 * a real prediction: the backend replays the distribution rules so a waiting ticket is announced
 * at one counter only.
 *
 * show:   'current' | 'next' | 'both'
 * layout: 'cards' | 'table'
 */

const TEXT = {
  fr: {
    titles: { current: 'Guichets · Tickets en cours', next: 'Prochains appels par guichet', both: 'Guichets' },
    subtitles: {
      current: 'Ticket actuellement servi à chaque guichet.',
      next: 'Le ticket indiqué sera le prochain appelé à ce guichet.',
      both: 'En cours : ticket servi maintenant · Prochain : ticket qui sera appelé ensuite.',
    },
    counter: 'Guichet', current: 'En cours', next: 'Prochain ticket', nextShort: 'Prochain',
    ticket: (n) => `N° ${n}`, noNext: 'Aucun ticket prévu', free: 'Libre',
  },
  en: {
    titles: { current: 'Counters · Now serving', next: 'Next calls per counter', both: 'Counters' },
    subtitles: {
      current: 'Ticket currently served at each counter.',
      next: 'The ticket shown will be the next one called at that counter.',
      both: 'Serving: ticket served now · Next: ticket that will be called next.',
    },
    counter: 'Counter', current: 'Serving', next: 'Next ticket', nextShort: 'Next',
    ticket: (n) => `No. ${n}`, noNext: 'No ticket expected', free: 'Free',
  },
  mg: {
    titles: { current: 'Varavarankely · Tapakila ankehitriny', next: 'Antso manaraka isaky ny varavarankely', both: 'Varavarankely' },
    subtitles: {
      current: 'Tapakila tompoina ankehitriny isaky ny varavarankely.',
      next: 'Ny tapakila voalaza no ho antsoina manaraka eo amin’io varavarankely io.',
      both: 'Ankehitriny : tapakila tompoina izao · Manaraka : tapakila ho antsoina avy eo.',
    },
    counter: 'Varavarankely', current: 'Ankehitriny', next: 'Tapakila manaraka', nextShort: 'Manaraka',
    ticket: (n) => `N° ${n}`, noNext: 'Tsy misy tapakila', free: 'Malalaka',
  },
};

const DEMO = [
  { name: '1', current: { number: 42 }, next: { number: 45 } },
  { name: '2', current: { number: 43 }, next: { number: 46 } },
  { name: '3', current: null, next: { number: 44 } },
];

/** One row per counter; agents sharing a counter are merged. */
function groupByCounter(list) {
  const map = new Map();
  list.forEach(c => {
    if (c.hasCounter === false) return; // agents without a counter never serve
    const name = c.counterName || `#${c.counterID ?? c.agentID}`;
    const row = map.get(name) || { name, current: null, next: null };
    row.current = row.current || c.currentTicket || null;
    const next = (c.upcoming && c.upcoming[0]) || c.nextTicket || null;
    if (next && (!row.next || (next.etaMinutes ?? 0) < (row.next.etaMinutes ?? 0))) row.next = next;
    map.set(name, row);
  });
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export default function CountersWidget({
  width = 800, height = 400,
  show = 'current', layout = 'cards',
  title = '', showTitle = true, showSubtitle = false, counterPrefix = '', columns = 0, idleText = '—', lang = 'fr',
  accent = '#0f5fbf', background = '#121a2b', cellBg = '#1b2540', textColor = '#ffffff', mutedColor = '#94a3b8',
  radius = 18, fontScale = 1, refreshInterval = 4000, editMode = false,
}) {
  const t = TEXT[lang] || TEXT.fr;
  const mode = ['current', 'next', 'both'].includes(show) ? show : 'current';
  const withCurrent = mode !== 'next';
  const withNext = mode !== 'current';

  const { data } = usePolling('/tickets/counterForecastPublic', refreshInterval, { depth: 1 });
  let rows = groupByCounter(data?.counters || []);
  if (!rows.length && editMode) rows = DEMO;

  // Flash a counter when the ticket it serves changes (a new call)
  const previous = useRef({});
  const [changed, setChanged] = useState({});
  useEffect(() => {
    const flags = {};
    rows.forEach(r => {
      const n = r.current ? ticketLabel(r.current) : null; // label: A1 and B1 are different calls
      if (previous.current[r.name] !== undefined && previous.current[r.name] !== n && n !== null) flags[r.name] = Date.now();
      previous.current[r.name] = n;
    });
    if (Object.keys(flags).length) setChanged(prev => ({ ...prev, ...flags }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const isFlashing = (name) => withCurrent && changed[name] && Date.now() - changed[name] < 6000;

  const heading = title || t.titles[mode];
  const subtitle = t.subtitles[mode];

  return layout === 'table'
    ? renderTable()
    : renderCards();

  // ----------------------------------------------------------------- table
  function renderTable() {
    const pad = Math.min(width, height) * 0.03;
    const titleSize = Math.min(height * 0.07, width * 0.035) * fontScale;
    const subSize = titleSize * 0.5;
    const headSize = Math.min(height * 0.035, width * 0.02) * fontScale;
    const used = (showTitle ? titleSize * 1.5 : 0) + (showSubtitle ? subSize * 1.6 : 0) + headSize * 2.4 + pad * 2;
    const rowH = Math.max(1, (height - used) / Math.max(1, rows.length));
    const cellSize = Math.min(rowH * 0.42, width * 0.04) * fontScale;

    return (
      <div className="ctw ctw-table-mode" style={{ width, height, background, color: textColor, borderRadius: radius, padding: pad }}>
        {showTitle && heading && <div className="ctw-title" style={{ fontSize: titleSize }}>{heading}</div>}
        {showSubtitle && <div className="ctw-subtitle" style={{ fontSize: subSize, color: mutedColor }}>{subtitle}</div>}
        <table className="ctw-table" style={{ '--ctw-line': cellBg }}>
          <thead>
            <tr style={{ fontSize: headSize, color: mutedColor }}>
              <th>{t.counter}</th>
              {withCurrent && <th>{t.current}</th>}
              {withNext && <th>{t.next}</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr
                key={r.name}
                className={isFlashing(r.name) ? 'is-new' : ''}
                style={{ height: rowH, fontSize: cellSize, background: i % 2 ? 'transparent' : cellBg }}
              >
                <td className="ctw-counter">{counterPrefix}{r.name}</td>
                {withCurrent && (
                  <td>
                    {r.current
                      ? <span className="ctw-badge" style={{ background: accent }}>{t.ticket(ticketLabel(r.current))}</span>
                      : <span style={{ color: mutedColor }}>{idleText || t.free}</span>}
                  </td>
                )}
                {withNext && (
                  <td>
                    {r.next
                      ? (withCurrent
                        ? <span className="ctw-badge is-outline" style={{ borderColor: accent }}>{t.ticket(ticketLabel(r.next))}</span>
                        : <span className="ctw-badge" style={{ background: accent }}>{t.ticket(ticketLabel(r.next))}</span>)
                      : <span className="ctw-none" style={{ color: mutedColor }}>{t.noNext}</span>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // ----------------------------------------------------------------- cards
  function renderCards() {
    const u = (Math.min(width, height) / 100) * fontScale;
    const cols = columns > 0
      ? columns
      : Math.max(1, Math.min(rows.length || 1, Math.round((width / Math.max(1, height)) * 2)));
    return (
      <div className="ctw ctw-cards-mode" style={{ width, height, background, color: textColor, borderRadius: radius, padding: u * 3, gap: u * 2 }}>
        {showTitle && heading && <div className="ctw-title" style={{ fontSize: u * 5 }}>{heading}</div>}
        {showSubtitle && <div className="ctw-subtitle" style={{ fontSize: u * 2.8, color: mutedColor }}>{subtitle}</div>}
        <div className="ctw-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: u * 2 }}>
          {rows.map(r => {
            // Main number: the served ticket, or the next one in "next" mode
            const main = withCurrent ? r.current : r.next;
            const busy = !!main;
            return (
              <div
                key={r.name}
                className={`ctw-card ${busy ? 'is-busy' : ''} ${isFlashing(r.name) ? 'is-new' : ''}`}
                style={{ background: busy && withCurrent ? accent : cellBg, borderRadius: radius * 0.7, padding: u * 2 }}
              >
                <div className="ctw-card-name" style={{ fontSize: u * 4.5, color: busy && withCurrent ? textColor : mutedColor }}>
                  {counterPrefix}{r.name}
                </div>
                {!withCurrent && <div className="ctw-card-label" style={{ fontSize: u * 3, color: mutedColor }}>{t.nextShort}</div>}
                <div className="ctw-card-number" style={{ fontSize: u * 13, color: !withCurrent && busy ? accent : undefined }}>
                  {main ? ticketLabel(main) : (withCurrent ? idleText : '—')}
                </div>
                {mode === 'both' && (
                  <div className="ctw-card-next" style={{ fontSize: u * 3.6, color: busy ? textColor : mutedColor }}>
                    {t.nextShort} : {r.next ? t.ticket(ticketLabel(r.next)) : '—'}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }
}
