import React, { useEffect, useRef, useState } from 'react';
import {
  BACKGROUNDS, DEFAULT_THEME, FONTS, LANGS, MAX_LIBRARY_SIZE, PRESETS, TEXT_SIZES, TILE_STYLES,
  normalizeTheme, sameTheme, themeFromFileText, themeToFileText,
} from '../theme';
import { getTranslation } from '../translations';
import './ThemeEditor.css';

const LANG_LABELS = { fr: 'Français', mg: 'Malagasy', en: 'English' };

const Swatches = ({ theme }) => (
  <span className="te-swatches" aria-hidden="true">
    {[theme.colors.background, theme.colors.surface, theme.colors.brand, theme.colors.text].map((c, i) => (
      <span key={i} style={{ background: c }} />
    ))}
  </span>
);

const Segmented = ({ options, value, onChange }) => (
  <div className="te-segmented" role="group">
    {options.map(o => (
      <button key={o.value} type="button" className={o.value === value ? 'active' : ''} onClick={() => onChange(o.value)}>
        {o.label}
      </button>
    ))}
  </div>
);

const ColorField = ({ label, value, onChange }) => {
  const [textValue, setTextValue] = useState(value);
  useEffect(() => setTextValue(value), [value]);
  return (
    <label className="te-color">
      <span>{label}</span>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <input
        type="text"
        value={textValue}
        maxLength={7}
        onChange={(e) => {
          setTextValue(e.target.value);
          if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toLowerCase());
        }}
      />
    </label>
  );
};

/**
 * Appearance editor docked beside the live kiosk.
 * Props:
 *   savedTheme, library: current stored values
 *   onPreview(theme): apply a draft live (not saved)
 *   onSaveActive(theme) / onSaveLibrary(list): persist, resolve to { ok, status }
 *   onClose(): close (caller restores the saved theme)
 */
function ThemeEditor({ savedTheme, library, onPreview, onSaveActive, onSaveLibrary, onClose }) {
  const [draft, setDraft] = useState(() => normalizeTheme(savedTheme));
  const [lib, setLib] = useState(library || []);
  const [message, setMessage] = useState(null); // { ok, text }
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [welcomeLang, setWelcomeLang] = useState('fr');
  const fileInput = useRef(null);

  const dirty = !sameTheme(draft, savedTheme);

  useEffect(() => { onPreview(draft); }, [draft, onPreview]);

  const update = (section, key, value) =>
    setDraft(prev => normalizeTheme({ ...prev, [section]: { ...prev[section], [key]: value } }));

  const updateWelcome = (field, lang, value) =>
    setDraft(prev => normalizeTheme({
      ...prev,
      content: { ...prev.content, [field]: { ...prev.content[field], [lang]: value } },
    }));

  const flash = (ok, text) => setMessage({ ok, text });
  const failText = (result, what) =>
    result?.status === 401 || result?.status === 403
      ? 'Admin session expired. Close and log in again.'
      : `Could not save ${what}. Check the server and try again.`;

  // Presets change the look but keep the custom welcome texts and toggles
  const applyPreset = (preset) => setDraft(prev => normalizeTheme({ ...preset, content: prev.content }));

  const saveActive = async () => {
    setBusy(true);
    const result = await onSaveActive(draft);
    setBusy(false);
    flash(result?.ok, result?.ok ? `“${draft.name}” is now the kiosk theme.` : failText(result, 'the theme'));
  };

  const saveToLibrary = async () => {
    const name = draft.name.trim() || 'Untitled';
    const next = [normalizeTheme({ ...draft, name }), ...lib.filter(t => t.name !== name)].slice(0, MAX_LIBRARY_SIZE);
    setBusy(true);
    const result = await onSaveLibrary(next);
    setBusy(false);
    if (result?.ok) {
      setLib(next);
      flash(true, `Saved “${name}” to the library.`);
    } else {
      flash(false, failText(result, 'the library'));
    }
  };

  const deleteFromLibrary = async (name) => {
    const next = lib.filter(t => t.name !== name);
    setBusy(true);
    const result = await onSaveLibrary(next);
    setBusy(false);
    setConfirmDelete(null);
    if (result?.ok) {
      setLib(next);
      flash(true, `Deleted “${name}”.`);
    } else {
      flash(false, failText(result, 'the library'));
    }
  };

  const exportFile = () => {
    const blob = new Blob([themeToFileText(draft)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = draft.name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'theme';
    a.href = url;
    a.download = `kiosk-theme-${slug}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash(true, `Exported ${a.download}.`);
  };

  const importFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 200 * 1024) {
      flash(false, 'That file is too large to be a theme.');
      return;
    }
    try {
      const theme = themeFromFileText(await file.text());
      setDraft(theme);
      flash(true, `Loaded “${theme.name}” from file. Save to apply it.`);
    } catch (err) {
      flash(false, err instanceof SyntaxError ? 'That file is not valid JSON.' : err.message);
    }
  };

  return (
    <aside className="te-panel" aria-label="Kiosk appearance">
      <header className="te-header">
        <div>
          <h2>Appearance</h2>
          <p>{dirty ? 'Previewing unsaved changes' : 'Showing the saved theme'}</p>
        </div>
        <button className="te-close" onClick={onClose} aria-label="Close">✕</button>
      </header>

      <div className="te-body">
        {message && <div className={`te-message ${message.ok ? 'ok' : 'error'}`} role="status">{message.text}</div>}

        <section className="te-section">
          <h3>Start from a preset</h3>
          <div className="te-presets">
            {PRESETS.map(p => (
              <button key={p.name} type="button" className="te-preset" onClick={() => applyPreset(p)}>
                <Swatches theme={p} />
                <span>{p.name}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="te-section">
          <h3>Theme name</h3>
          <input className="te-input" type="text" value={draft.name} maxLength={60}
            onChange={(e) => setDraft(prev => ({ ...prev, name: e.target.value }))} />
        </section>

        <section className="te-section">
          <h3>Colors</h3>
          <ColorField label="Brand (buttons, ticket)" value={draft.colors.brand} onChange={(v) => update('colors', 'brand', v)} />
          <ColorField label="Page background" value={draft.colors.background} onChange={(v) => update('colors', 'background', v)} />
          <ColorField label="Cards & header" value={draft.colors.surface} onChange={(v) => update('colors', 'surface', v)} />
          <ColorField label="Main text" value={draft.colors.text} onChange={(v) => update('colors', 'text', v)} />
          <ColorField label="Secondary text" value={draft.colors.muted} onChange={(v) => update('colors', 'muted', v)} />
        </section>

        <section className="te-section">
          <h3>Tiles & background</h3>
          <div className="te-field">
            <span>Tile style</span>
            <Segmented options={TILE_STYLES.map(s => ({ value: s.id, label: s.label }))}
              value={draft.shape.tileStyle} onChange={(v) => update('shape', 'tileStyle', v)} />
          </div>
          <div className="te-field">
            <span>Background</span>
            <Segmented options={BACKGROUNDS.map(b => ({ value: b.id, label: b.label }))}
              value={draft.shape.background} onChange={(v) => update('shape', 'background', v)} />
          </div>
          <label className="te-field">
            <span>Corner roundness: {draft.shape.radius}px</span>
            <input type="range" min="0" max="40" step="2" value={draft.shape.radius}
              onChange={(e) => update('shape', 'radius', Number(e.target.value))} />
          </label>
        </section>

        <section className="te-section">
          <h3>Text</h3>
          <label className="te-field">
            <span>Font</span>
            <select className="te-input" value={draft.typography.font} onChange={(e) => update('typography', 'font', e.target.value)}>
              {FONTS.map(f => <option key={f.id} value={f.id} style={{ fontFamily: f.css }}>{f.label}</option>)}
            </select>
          </label>
          <div className="te-field">
            <span>Size</span>
            <Segmented options={TEXT_SIZES} value={draft.typography.scale} onChange={(v) => update('typography', 'scale', v)} />
          </div>
        </section>

        <section className="te-section">
          <h3>Content</h3>
          <label className="te-check">
            <input type="checkbox" checked={draft.content.showWelcome} onChange={(e) => update('content', 'showWelcome', e.target.checked)} />
            Show welcome headline
          </label>
          <label className="te-check">
            <input type="checkbox" checked={draft.content.showClock} onChange={(e) => update('content', 'showClock', e.target.checked)} />
            Show clock
          </label>
          <label className="te-check">
            <input type="checkbox" checked={draft.content.showDescriptions} onChange={(e) => update('content', 'showDescriptions', e.target.checked)} />
            Show service descriptions
          </label>

          {draft.content.showWelcome && (
            <div className="te-welcome">
              <Segmented options={LANGS.map(l => ({ value: l, label: LANG_LABELS[l] }))} value={welcomeLang} onChange={setWelcomeLang} />
              <input className="te-input" type="text" maxLength={120}
                placeholder={getTranslation(welcomeLang, 'welcome')}
                value={draft.content.welcomeTitle[welcomeLang]}
                onChange={(e) => updateWelcome('welcomeTitle', welcomeLang, e.target.value)} />
              <input className="te-input" type="text" maxLength={120}
                placeholder={getTranslation(welcomeLang, 'welcomeSub')}
                value={draft.content.welcomeSubtitle[welcomeLang]}
                onChange={(e) => updateWelcome('welcomeSubtitle', welcomeLang, e.target.value)} />
              <small>Leave empty to use the default text.</small>
            </div>
          )}
        </section>

        <section className="te-section">
          <h3>My saved themes</h3>
          {lib.length === 0 && <p className="te-hint">No saved themes yet. Use “Save to library” below.</p>}
          <ul className="te-library">
            {lib.map(t => (
              <li key={t.name}>
                <Swatches theme={t} />
                <span className="te-library-name">{t.name}</span>
                {confirmDelete === t.name ? (
                  <>
                    <button type="button" className="te-link danger" disabled={busy} onClick={() => deleteFromLibrary(t.name)}>Delete</button>
                    <button type="button" className="te-link" onClick={() => setConfirmDelete(null)}>Keep</button>
                  </>
                ) : (
                  <>
                    <button type="button" className="te-link" onClick={() => setDraft(normalizeTheme(t))}>Load</button>
                    <button type="button" className="te-link" onClick={() => setConfirmDelete(t.name)}>Delete</button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <button type="button" className="te-btn" disabled={busy} onClick={saveToLibrary}>
            Save to library as “{draft.name || 'Untitled'}”
          </button>
        </section>

        <section className="te-section">
          <h3>File</h3>
          <div className="te-row">
            <button type="button" className="te-btn" onClick={exportFile}>Export…</button>
            <button type="button" className="te-btn" onClick={() => fileInput.current?.click()}>Import…</button>
            <button type="button" className="te-btn" onClick={() => setDraft(normalizeTheme({ ...DEFAULT_THEME }))}>Reset to default</button>
          </div>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={importFile} />
          <p className="te-hint">Export a theme to reuse it on another kiosk, then import it there.</p>
        </section>
      </div>

      <footer className="te-footer">
        <button type="button" className="te-btn" onClick={onClose}>{dirty ? 'Discard' : 'Close'}</button>
        <button type="button" className="te-btn te-primary" disabled={busy || !dirty} onClick={saveActive}>
          {busy ? 'Saving…' : 'Save & apply'}
        </button>
      </footer>
    </aside>
  );
}

export default ThemeEditor;
