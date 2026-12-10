import React, { useRef } from 'react';

const HANDLES = [
  // [name, cursor, dx->x, dx->w, dy->y, dy->h]
  ['nw', 'nwse-resize', 1, -1, 1, -1],
  ['n', 'ns-resize', 0, 0, 1, -1],
  ['ne', 'nesw-resize', 0, 1, 1, -1],
  ['e', 'ew-resize', 0, 1, 0, 0],
  ['se', 'nwse-resize', 0, 1, 0, 1],
  ['s', 'ns-resize', 0, 0, 0, 1],
  ['sw', 'nesw-resize', 1, -1, 0, 1],
  ['w', 'ew-resize', 1, -1, 0, 0],
];

const MIN_SIZE = 24;

/**
 * Positions a widget and, in edit mode, lets it be selected, moved and resized.
 * `onChange(geometry, { commit })` receives { x, y, width, height }.
 */
export default function WidgetFrame({
  geometry, zIndex, editMode, selected, snap, label, scale = 1,
  onSelect, onChange, onCommit, children,
}) {
  const drag = useRef(null);
  const { x = 0, y = 0, width = 200, height = 100 } = geometry;
  const round = (v) => (snap ? Math.round(v / snap) * snap : Math.round(v));

  const start = (e, mode) => {
    if (!editMode || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect?.();
    drag.current = { mode, startX: e.clientX, startY: e.clientY, orig: { x, y, width, height }, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    // Pointer moves are in window pixels; the canvas may be shown scaled
    const dx = (e.clientX - d.startX) / scale;
    const dy = (e.clientY - d.startY) / scale;
    if (!d.moved && (Math.abs(dx) + Math.abs(dy)) * scale < 3) return;
    d.moved = true;
    const o = d.orig;
    if (d.mode === 'move') {
      onChange({ x: round(o.x + dx), y: round(o.y + dy), width: o.width, height: o.height });
      return;
    }
    const [, , fx, fw, fy, fh] = HANDLES.find(h => h[0] === d.mode);
    let nx = o.x + fx * dx;
    let nw = o.width + fw * dx;
    let ny = o.y + fy * dy;
    let nh = o.height + fh * dy;
    if (nw < MIN_SIZE) { if (fx) nx -= MIN_SIZE - nw; nw = MIN_SIZE; }
    if (nh < MIN_SIZE) { if (fy) ny -= MIN_SIZE - nh; nh = MIN_SIZE; }
    onChange({ x: round(nx), y: round(ny), width: round(nw), height: round(nh) });
  };

  const end = (e) => {
    const d = drag.current;
    drag.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (d?.moved) onCommit?.();
  };

  return (
    <div
      className={`wf ${editMode ? 'wf-edit' : ''} ${selected ? 'wf-selected' : ''}`}
      style={{ left: x, top: y, width, height, zIndex }}
      onPointerDown={(e) => start(e, 'move')}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div className="wf-content">{children}</div>
      {editMode && selected && (
        <>
          <div className="wf-label">{label} · {width}×{height}</div>
          {HANDLES.map(([name, cursor]) => (
            <div
              key={name}
              className={`wf-handle wf-handle-${name}`}
              style={{ cursor }}
              onPointerDown={(e) => start(e, name)}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
            />
          ))}
        </>
      )}
    </div>
  );
}
