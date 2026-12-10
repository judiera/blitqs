import React, { useLayoutEffect, useRef, useState } from 'react';
import { Icon, ServiceGlyph, accentForService } from './Icons';
import api from '../api';

/*
 * Service tiles always fit in the visible area (no scrolling on a kiosk).
 * The menu measures the space it gets and computes how many tiles fit with a readable minimum
 * size. If they all fit, they are spread over the space (fewer services → bigger tiles). If not,
 * the tiles are split into pages with big left / right arrows (swipe also works).
 */

const GAP = 24;
/** Width reserved for each paging arrow + its gap (matches .ts-page-arrow in styles.css). */
const arrowSpace = (width) => (width <= 900 ? 80 + GAP : 112 + GAP);
const MAX_TILE_H = 260;     // tiles never grow taller than this

/** Minimum readable tile size for the available width (matches styles.css breakpoints). */
const minTile = (width) => (width <= 860 ? { w: 300, h: 120 } : { w: 440, h: 150 });

function computeLayout(width, height, count) {
  if (!width || !height || !count) return { cols: 1, rows: Math.max(1, count), perPage: count, paged: false, tileH: 0 };
  // The minimum tile size depends on the screen, not on the room left by the arrows,
  // so paging never shrinks the tiles below what the same screen shows without paging
  const min = minTile(width);
  const fit = (w) => {
    return {
      maxCols: Math.max(1, Math.floor((w + GAP) / (min.w + GAP))),
      maxRows: Math.max(1, Math.floor((height + GAP) / (min.h + GAP))),
    };
  };
  let { maxCols, maxRows } = fit(width);
  if (count <= maxCols * maxRows) {
    // Everything fits: as few columns as possible (bigger, easier tiles), then rows to match
    const cols = Math.min(maxCols, Math.max(1, Math.ceil(count / maxRows)));
    const rows = Math.ceil(count / cols);
    const tileH = Math.min(MAX_TILE_H, (height - GAP * (rows - 1)) / rows);
    return { cols, rows, perPage: count, paged: false, tileH: Math.max(min.h, tileH) };
  }
  // Paging: arrows take room on both sides
  ({ maxCols, maxRows } = fit(width - arrowSpace(width) * 2));
  const tileH = Math.min(MAX_TILE_H, (height - GAP * (maxRows - 1)) / maxRows);
  return { cols: maxCols, rows: maxRows, perPage: maxCols * maxRows, paged: true, tileH: Math.max(min.h, tileH) };
}

const ServiceMenu = ({ services, getTitle, getDesc, onSelect, emptyText, t = (k) => k }) => {
  const boxRef = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [page, setPage] = useState(0);
  const swipe = useRef(null);
  const swiped = useRef(false);

  // Measure the whole row, arrows included (clientWidth/Height are in the view's own CSS pixels,
  // so the theme's text scale (CSS zoom) is taken into account)
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [services.length]);

  const layout = computeLayout(size.w, size.h, services.length);
  const pages = layout.paged ? Math.ceil(services.length / layout.perPage) : 1;
  const current = Math.min(page, pages - 1);

  if (!services.length) {
    return <div className="ts-empty">{emptyText}</div>;
  }

  const visible = layout.paged
    ? services.slice(current * layout.perPage, (current + 1) * layout.perPage)
    : services;
  const go = (delta) => setPage(Math.max(0, Math.min(pages - 1, current + delta)));

  // Finger swipe between pages (a short tap still selects a tile)
  const onPointerDown = (e) => { swipe.current = { x: e.clientX, y: e.clientY }; swiped.current = false; };
  const onPointerUp = (e) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || !layout.paged) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      swiped.current = true; // the click that follows must not select the tile under the finger
      go(dx < 0 ? 1 : -1);
    }
  };
  const onClickCapture = (e) => {
    if (swiped.current) { swiped.current = false; e.stopPropagation(); e.preventDefault(); }
  };

  const big = layout.tileH >= 200;
  const fillText = (key, values) => Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, v), t(key));

  return (
    <div className="ts-menu">
      <div ref={boxRef} className={`ts-menu-row ${layout.paged ? 'is-paged' : ''}`}>
        {layout.paged && (
          <button
            type="button"
            className="ts-page-arrow"
            onClick={() => go(-1)}
            disabled={current === 0}
            aria-label={t('prevPage')}
          >
            <Icon name="chevronLeft" size={56} strokeWidth={2.4} />
          </button>
        )}

        <div className="ts-menu-box" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onClickCapture={onClickCapture}>
          <div
            key={current}
            className={`ts-grid ts-grid-fit ${big ? 'ts-grid-big' : ''}`}
            style={{
              gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`,
              gridAutoRows: layout.tileH ? `${layout.tileH}px` : undefined,
            }}
          >
            {visible.map((s, index) => {
              const accent = accentForService(s);
              const desc = getDesc(s);
              return (
                <button
                  key={s.serviceCode}
                  className="ts-tile"
                  style={{ '--tile-accent': accent, animationDelay: `${Math.min(index, 10) * 40}ms` }}
                  onClick={() => onSelect(s)}
                >
                  <span className="ts-tile-icon">
                    <ServiceGlyph service={s} apiBase={api.defaults.baseURL} size={big ? 48 : 40} strokeWidth={1.7} />
                  </span>
                  <span className="ts-tile-body">
                    <span className="ts-tile-title">{getTitle(s)}</span>
                    {desc && desc !== getTitle(s) && <span className="ts-tile-desc">{desc}</span>}
                  </span>
                  <span className="ts-tile-go" aria-hidden="true">
                    <Icon name="chevronRight" size={26} strokeWidth={2.2} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {layout.paged && (
          <button
            type="button"
            className="ts-page-arrow"
            onClick={() => go(1)}
            disabled={current >= pages - 1}
            aria-label={t('nextPage')}
          >
            <Icon name="chevronRight" size={56} strokeWidth={2.4} />
          </button>
        )}
      </div>

      {layout.paged && (
        <div className="ts-pager" aria-live="polite">
          <div className="ts-pager-dots">
            {Array.from({ length: pages }, (_, i) => (
              <button
                key={i}
                type="button"
                className={`ts-pager-dot ${i === current ? 'active' : ''}`}
                onClick={() => setPage(i)}
                aria-label={fillText('pageOf', { p: i + 1, n: pages })}
              />
            ))}
          </div>
          <span className="ts-pager-text">{fillText('pageOf', { p: current + 1, n: pages })}</span>
        </div>
      )}
    </div>
  );
};

export default ServiceMenu;
