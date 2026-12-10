import React, { useEffect, useRef, useState } from 'react';
import { CATEGORIES, WIDGETS } from '../widgets/registry';
import appBuild from '../appBuild';

export default function EditorToolbar({
  onLive, onSaveAndLive, onAdd, canUndo, canRedo, onUndo, onRedo, snap, onToggleSnap,
  onDefaultLayout, onExport, onClear, widgetCount, zoom = 1, screenSize,
  themeName, screenName, dirty, saving, onSave, onThemes,
}) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [confirmLive, setConfirmLive] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const paletteRef = useRef(null);

  useEffect(() => {
    if (!paletteOpen) return undefined;
    const close = (e) => { if (paletteRef.current && !paletteRef.current.contains(e.target)) setPaletteOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [paletteOpen]);

  return (
    <div className="et">
      {!confirmLive ? (
        <button type="button" className="et-btn et-live" onClick={() => (dirty ? setConfirmLive(true) : onLive())}
          title="Back to the live screen (it shows the theme in use for this screen)">
          <span className="et-dot" /> Live
        </button>
      ) : (
        <>
          <span className="et-count">Unsaved changes:</span>
          <button type="button" className="et-btn et-primary" disabled={saving} onClick={() => { setConfirmLive(false); onSaveAndLive(); }}>Save</button>
          <button type="button" className="et-btn et-danger-solid" onClick={() => { setConfirmLive(false); onLive(); }}>Discard</button>
          <button type="button" className="et-btn" onClick={() => setConfirmLive(false)}>Keep editing</button>
        </>
      )}

      <div className="et-sep" />

      <div className="et-palette-wrap" ref={paletteRef}>
        <button type="button" className={`et-btn et-primary ${paletteOpen ? 'active' : ''}`} onClick={() => setPaletteOpen(o => !o)}>
          + Add widget
        </button>
        {paletteOpen && (
          <div className="et-palette">
            {CATEGORIES.map(cat => {
              const items = Object.entries(WIDGETS).filter(([, d]) => d.category === cat);
              if (!items.length) return null;
              return (
                <div key={cat} className="et-cat">
                  <div className="et-cat-title">{cat}</div>
                  <div className="et-cat-items">
                    {items.map(([type, d]) => (
                      <button key={type} type="button" className="et-item" onClick={() => { onAdd(type); setPaletteOpen(false); }}>
                        <span className="et-item-icon">{d.icon}</span>
                        <span className="et-item-text">
                          <strong>{d.label}</strong>
                          <small>{d.description}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <button type="button" className="et-btn" disabled={!canUndo} onClick={onUndo} title="Undo (Ctrl+Z)">↶</button>
      <button type="button" className="et-btn" disabled={!canRedo} onClick={onRedo} title="Redo (Ctrl+Y)">↷</button>

      <label className="et-toggle" title="Snap positions and sizes to an 8px grid">
        <input type="checkbox" checked={snap} onChange={onToggleSnap} /> Snap
      </label>

      <div className="et-spacer" />

      <button type="button" className="et-btn et-layout" onClick={onThemes}
        title="Themes: choose the theme of this screen, open another one, create, upload, rename, delete">
        {dirty && <span className="et-unsaved" title="Unsaved changes" />}
        <span className="et-layout-name">{themeName ? `Theme: ${themeName}` : 'Theme not saved'}</span>
        <span className="et-layout-screen">{screenName}</span>
        <span aria-hidden="true">▾</span>
      </button>
      <button type="button" className="et-btn et-primary" onClick={onSave} disabled={saving || (!!themeName && !dirty)}
        title={themeName ? 'Save to the server; screens showing this theme update within 15 s' : 'Save as a new theme'}>
        {saving ? 'Saving…' : 'Save'}
      </button>
      <div className="et-sep" />

      {screenSize && (
        <span className="et-count" title="Design resolution of the screen · preview zoom (change it in the Screen settings: click an empty area)">
          {screenSize.w}×{screenSize.h} · {Math.round(zoom * 100)}%
        </span>
      )}
      <span className="et-count">{widgetCount} widget{widgetCount === 1 ? '' : 's'}</span>
      <span className="et-count" title={appBuild.commit ? `commit ${appBuild.commit}` : undefined}>{appBuild.label}</span>
      <button type="button" className="et-btn" onClick={onDefaultLayout} title="Replace with the default layout for this screen size">Default layout</button>
      <button type="button" className="et-btn" onClick={onExport} title="Download the layout as a file (upload a file from the layouts menu)">Export</button>
      {!confirmClear ? (
        <button type="button" className="et-btn et-danger" onClick={() => setConfirmClear(true)}>Clear</button>
      ) : (
        <>
          <button type="button" className="et-btn et-danger-solid" onClick={() => { onClear(); setConfirmClear(false); }}>Clear all</button>
          <button type="button" className="et-btn" onClick={() => setConfirmClear(false)}>Cancel</button>
        </>
      )}
    </div>
  );
}
