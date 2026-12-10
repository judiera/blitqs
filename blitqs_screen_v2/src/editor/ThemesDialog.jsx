import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../utils/api';
import {
  listLayouts, listScreens, getLayout, createLayout, saveLayout, uploadLayout, updateLayout, putInUse,
  deleteLayout, isAdmin, adminName, login, logout, screenLabel,
} from '../utils/layoutsApi';

/**
 * Screen themes saved on the server, per screen number.
 *
 * props:
 *  screen            this PC's screen number ('' = not set: it shows the theme for all screens)
 *  screenLocked      the number comes from ?screen= in the address (cannot be changed here)
 *  onScreenChange(n) this PC is now screen n
 *  editing           theme record open in the editor ({ id, name, screenId, isActive }), or null
 *  dirty             the editor has unsaved changes
 *  getData()         the editor content (to save)
 *  defaultLayout()   the built-in default layout (to start a new theme)
 *  onEdit(record)    open a theme (full record) in the editor
 *  onSaved(record)   the editor content was saved as this theme
 *  onEditingChanged(record)  the theme open in the editor was renamed, moved or put in use
 *  onDeleted(id)
 *  onClose()
 */
const sameScreen = (a, b) => String(a ?? '') === String(b ?? '');
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

export default function ThemesDialog({
  screen, screenLocked, onScreenChange, editing, dirty, getData, defaultLayout,
  onEdit, onSaved, onEditingChanged, onDeleted, onClose,
}) {
  const [themes, setThemes] = useState(null);
  const [screens, setScreens] = useState([]);
  const [admin, setAdmin] = useState(isAdmin());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null); // { type: 'error' | 'ok', text }
  const [confirm, setConfirm] = useState(null); // { id, action: 'edit' | 'delete' }
  const [rowEdit, setRowEdit] = useState(null); // { id, mode: 'rename' | 'copy', value }
  const [cred, setCred] = useState({ agentName: '', password: '' });
  const [otherScreen, setOtherScreen] = useState('');
  const [create, setCreate] = useState(() => ({
    name: '', from: editing ? 'default' : 'current', use: false,
  }));
  const [upload, setUpload] = useState({ content: null, name: '', use: false });
  const fileRef = useRef(null);
  const here = screen || null;

  const refresh = useCallback(async () => {
    try {
      const [t, s] = await Promise.all([listLayouts(), listScreens().catch(() => [])]);
      setThemes(t);
      setScreens(s);
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
      setThemes([]);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /** Runs an action, shows its result, keeps the sign-in state in sync (a 401 signs out). */
  const run = async (fn, okText) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await fn();
      if (text || okText) setMessage({ type: 'ok', text: text || okText });
      await refresh();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setAdmin(isAdmin());
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------- groups
  const { mine, shared, others, shownId } = useMemo(() => {
    const list = themes || [];
    const own = here ? list.filter(t => sameScreen(t.screenId, here)).sort(byName) : [];
    const all = list.filter(t => !t.screenId).sort(byName);
    const rest = {};
    list.filter(t => t.screenId && !sameScreen(t.screenId, here)).forEach(t => { (rest[t.screenId] ||= []).push(t); });
    const shown = own.find(t => t.isActive) || all.find(t => t.isActive) || null;
    return {
      mine: own,
      shared: all,
      others: Object.entries(rest).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })),
      shownId: shown?.id ?? null,
    };
  }, [themes, here]);

  const screenOptions = useMemo(() => {
    const opts = screens.map(s => ({
      value: s.screenId,
      label: `Screen ${s.screenId}${s.name ? ` · ${s.name}` : ''}${s.counters.length ? ` (${s.counters.join(', ')})` : ''}`,
    }));
    if (here && !opts.some(o => o.value === here)) opts.push({ value: here, label: `Screen ${here}` });
    return opts;
  }, [screens, here]);

  // ---------------------------------------------------------------- actions
  const signIn = (e) => {
    e.preventDefault();
    run(async () => {
      await login(cred.agentName.trim(), cred.password);
      setCred({ agentName: '', password: '' });
    });
  };

  const edit = (id) => run(async () => {
    onEdit(await getLayout(id));
    onClose();
  });

  const save = () => run(async () => {
    onSaved(await saveLayout(editing.id, getData()));
    return `Saved “${editing.name}”.`;
  });

  const use = (t) => run(async () => {
    const updated = await putInUse(t.id);
    if (editing?.id === t.id) onEditingChanged(updated);
    return t.screenId ? `“${t.name}” is now shown on ${screenLabel(t.screenId)}.` : `“${t.name}” is now used by every screen without its own theme.`;
  });

  const stopUsing = (t) => run(async () => {
    const updated = await updateLayout(t.id, { isActive: false });
    if (editing?.id === t.id) onEditingChanged(updated);
    return `${screenLabel(t.screenId)} now shows the theme for all screens.`;
  });

  const rename = (t, name) => run(async () => {
    const updated = await updateLayout(t.id, { name: name.trim() });
    if (editing?.id === t.id) onEditingChanged(updated);
    setRowEdit(null);
    return 'Renamed.';
  });

  /** Copy a theme to this screen (or duplicate it on the same screen). */
  const copy = (t, name) => run(async () => {
    const source = await getLayout(t.id);
    await createLayout({ name: name.trim(), config: source.config, screenId: here, description: source.description });
    setRowEdit(null);
    return `Copied to ${screenLabel(here)} as “${name.trim()}”.`;
  });

  const remove = (t) => run(async () => {
    await deleteLayout(t.id);
    onDeleted(t.id);
    setConfirm(null);
    return `Deleted “${t.name}”.`;
  });

  const createTheme = (e) => {
    e.preventDefault();
    const name = create.name.trim();
    run(async () => {
      const config = create.from === 'current' ? getData() : create.from === 'default' ? defaultLayout() : { ...getData(), widgets: [] };
      const created = await createLayout({ name, config, screenId: here, isActive: create.use });
      if (create.from === 'current') onSaved(created); else onEdit(created);
      setCreate(c => ({ ...c, name: '' }));
      return `Created “${name}”${create.use ? ` and shown on ${screenLabel(here)}` : ''}. It is open in the editor.`;
    });
  };

  const pickFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let content = null;
      let name = file.name.replace(/\.(json|blt)$/i, '');
      try {
        content = JSON.parse(reader.result);
        if (content && typeof content.name === 'string' && content.config) name = content.name; // .blt export
      } catch {
        setMessage({ type: 'error', text: 'This file is not valid JSON.' });
      }
      setUpload(u => ({ ...u, content, name }));
    };
    reader.readAsText(file);
  };

  const sendUpload = (e) => {
    e.preventDefault();
    const name = upload.name.trim();
    run(async () => {
      const created = await uploadLayout({ name, config: upload.content, screenId: here, isActive: upload.use });
      setUpload(u => ({ content: null, name: '', use: u.use }));
      if (fileRef.current) fileRef.current.value = '';
      return `Uploaded “${created.name}” to ${screenLabel(here)}${upload.use ? ', now shown' : ''}.`;
    });
  };

  // ---------------------------------------------------------------- rows
  const asking = (id, action) => confirm && confirm.id === id && confirm.action === action;

  const row = (t, { foreign = false } = {}) => {
    const isEditing = editing?.id === t.id;
    const inUse = t.isActive;
    const mineOrShared = !foreign;
    const editingRow = rowEdit && rowEdit.id === t.id ? rowEdit : null;

    let actions;
    if (asking(t.id, 'edit')) {
      actions = (
        <>
          <span className="ld-warn">Unsaved changes will be lost.</span>
          <button type="button" className="et-btn et-danger-solid" onClick={() => { setConfirm(null); edit(t.id); }}>Discard and open</button>
          <button type="button" className="et-btn" onClick={() => setConfirm(null)}>Cancel</button>
        </>
      );
    } else if (asking(t.id, 'delete')) {
      actions = (
        <>
          <button type="button" className="et-btn et-danger-solid" onClick={() => remove(t)}>Delete “{t.name}”</button>
          <button type="button" className="et-btn" onClick={() => setConfirm(null)}>Cancel</button>
        </>
      );
    } else if (editingRow) {
      const valid = editingRow.value.trim() !== '';
      actions = (
        <form className="ld-inline" onSubmit={(e) => { e.preventDefault(); if (valid) (editingRow.mode === 'rename' ? rename : copy)(t, editingRow.value); }}>
          <input className="pp-input" autoFocus maxLength={100} value={editingRow.value}
            onChange={(e) => setRowEdit({ ...editingRow, value: e.target.value })} />
          <button type="submit" className="et-btn et-primary" disabled={!valid || busy}>
            {editingRow.mode === 'rename' ? 'Rename' : `Copy to ${screenLabel(here)}`}
          </button>
          <button type="button" className="et-btn" onClick={() => setRowEdit(null)}>Cancel</button>
        </form>
      );
    } else {
      const canUseHere = mineOrShared && !inUse;
      actions = (
        <>
          {!isEditing && (
            <button type="button" className="et-btn" disabled={busy} onClick={() => (dirty ? setConfirm({ id: t.id, action: 'edit' }) : edit(t.id))}
              title="Open it in the editor">Edit</button>
          )}
          {canUseHere && (
            <button type="button" className="et-btn et-primary" disabled={!admin || busy} onClick={() => use(t)}
              title={t.screenId ? `Show it on ${screenLabel(t.screenId)}` : 'Use it on every screen that has no theme of its own'}>
              {t.screenId ? 'Use on this screen' : 'Use for all screens'}
            </button>
          )}
          {mineOrShared && inUse && t.screenId && (
            <button type="button" className="et-btn" disabled={!admin || busy} onClick={() => stopUsing(t)}
              title="This screen will show the theme for all screens">Stop using</button>
          )}
          {mineOrShared && (
            <button type="button" className="et-btn" disabled={!admin || busy} onClick={() => setRowEdit({ id: t.id, mode: 'rename', value: t.name })}>Rename</button>
          )}
          <button type="button" className="et-btn" disabled={!admin || busy}
            onClick={() => setRowEdit({ id: t.id, mode: 'copy', value: `${t.name} (${here ? `screen ${here}` : 'copy'})` })}
            title={`Make a copy for ${screenLabel(here)}`}>
            {foreign || (here && !t.screenId) ? 'Copy here' : 'Duplicate'}
          </button>
          <a className="et-btn" href={`${api.defaults.baseURL}/display-configs/${t.id}/export`} download title="Download as a .blt file">Download</a>
          {mineOrShared && (
            <button type="button" className="et-btn et-danger" disabled={!admin || busy} onClick={() => setConfirm({ id: t.id, action: 'delete' })}>Delete</button>
          )}
        </>
      );
    }

    return (
      <li key={t.id} className={isEditing ? 'is-current' : ''}>
        <div className="ld-item">
          <strong>{t.name}</strong>
          {t.id === shownId && <span className="ld-badge ld-badge-live" title="This screen shows it">On this screen</span>}
          {inUse && t.id !== shownId && (
            <span className="ld-badge ld-badge-default">{t.screenId ? `In use on ${screenLabel(t.screenId)}` : 'In use for all screens'}</span>
          )}
          {isEditing && <span className="ld-badge">Open in editor{dirty ? ' · unsaved' : ''}</span>}
          <small>
            {t.widgetCount} widget{t.widgetCount === 1 ? '' : 's'} · updated {new Date(t.updatedAt).toLocaleString()}
            {t.description ? ` · ${t.description}` : ''}
          </small>
        </div>
        <div className="ld-actions">{actions}</div>
      </li>
    );
  };

  const list = (items, empty, opts) => (
    items.length ? <ul className="ld-list">{items.map(t => row(t, opts))}</ul> : <div className="ld-empty">{empty}</div>
  );

  // ---------------------------------------------------------------- render
  return (
    <div className="ld-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ld" role="dialog" aria-modal="true" aria-labelledby="ld-title">
        <div className="ld-head">
          <h2 id="ld-title">Screen themes</h2>
          <button type="button" className="ld-x" onClick={onClose} aria-label="Close">×</button>
        </div>

        {admin ? (
          <div className="ld-account">
            Signed in as <strong>{adminName()}</strong>
            <button type="button" className="ld-link" onClick={() => { logout(); setAdmin(false); }}>Sign out</button>
          </div>
        ) : (
          <form className="ld-login" onSubmit={signIn}>
            <span>Sign in as an administrator to save, upload, rename or delete themes.</span>
            <input className="pp-input" placeholder="Name" autoComplete="username" value={cred.agentName}
              onChange={(e) => setCred(c => ({ ...c, agentName: e.target.value }))} />
            <input className="pp-input" type="password" placeholder="Password" autoComplete="current-password" value={cred.password}
              onChange={(e) => setCred(c => ({ ...c, password: e.target.value }))} />
            <button type="submit" className="et-btn et-primary" disabled={busy || !cred.agentName.trim() || !cred.password}>Sign in</button>
          </form>
        )}

        {message && <div className={`ld-msg ld-msg-${message.type}`} role="status">{message.text}</div>}

        {/* This PC */}
        <section className="ld-section">
          <h3>This display</h3>
          {screenLocked ? (
            <div className="ld-current">
              This PC is <strong>{screenLabel(here)}</strong> (set by <code>?screen={screen}</code> in the address).
            </div>
          ) : (
            <div className="ld-row">
              <label className="ld-current" htmlFor="ld-screen">This PC is</label>
              <select id="ld-screen" className="pp-input ld-select" value={here || ''}
                onChange={(e) => { if (e.target.value !== '__other__') onScreenChange(e.target.value); else setOtherScreen(' '); }}>
                <option value="">Not set (shows the theme for all screens)</option>
                {screenOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                <option value="__other__">Other number…</option>
              </select>
              {otherScreen !== '' && (
                <form className="ld-inline" onSubmit={(e) => { e.preventDefault(); onScreenChange(otherScreen.trim()); setOtherScreen(''); }}>
                  <input className="pp-input" autoFocus placeholder="Screen number" maxLength={20} value={otherScreen.trim()}
                    onChange={(e) => setOtherScreen(e.target.value || ' ')} />
                  <button type="submit" className="et-btn" disabled={!otherScreen.trim()}>OK</button>
                </form>
              )}
            </div>
          )}
          <small className="ld-hint">
            Use the screen number set on the counters (agents call tickets to it). The choice is kept on this PC; open the
            screen with <code>?screen=2</code> in the address to fix it.
          </small>
          {editing && dirty && (
            <div className="ld-row">
              <span className="ld-current">“{editing.name}” has unsaved changes.</span>
              <button type="button" className="et-btn et-primary" disabled={!admin || busy} onClick={save}>Save “{editing.name}”</button>
            </div>
          )}
        </section>

        {/* Themes of this screen */}
        {themes === null ? (
          <div className="ld-empty">Loading…</div>
        ) : (
          <>
            {here && (
              <section className="ld-section">
                <h3>Themes of {screenLabel(here)}</h3>
                {list(mine, 'No theme of its own yet: it shows the theme for all screens. Create one below, upload a file, or copy one here.')}
              </section>
            )}

            <section className="ld-section">
              <h3>Themes for all screens</h3>
              {list(shared, 'None.')}
            </section>

            {others.length > 0 && (
              <details className="ld-section ld-details">
                <summary>Themes of other screens ({others.reduce((n, [, items]) => n + items.length, 0)})</summary>
                {others.map(([id, items]) => (
                  <div key={id} className="ld-group">
                    <h4>{screenLabel(id)}</h4>
                    {list(items, '', { foreign: true })}
                  </div>
                ))}
              </details>
            )}
          </>
        )}

        {/* New theme */}
        <section className="ld-section">
          <h3>New theme for {screenLabel(here)}</h3>
          <form className="ld-upload" onSubmit={createTheme}>
            <input className="pp-input" placeholder="Theme name" maxLength={100} value={create.name}
              onChange={(e) => setCreate(c => ({ ...c, name: e.target.value }))} />
            <select className="pp-input ld-select" value={create.from} onChange={(e) => setCreate(c => ({ ...c, from: e.target.value }))}>
              <option value="current">Start from what the editor shows</option>
              <option value="default">Start from the default layout</option>
              <option value="empty">Start empty</option>
            </select>
            <label className="ld-check">
              <input type="checkbox" checked={create.use} onChange={(e) => setCreate(c => ({ ...c, use: e.target.checked }))} />
              Show it on {here ? 'this screen' : 'all screens'}
            </label>
            <button type="submit" className="et-btn et-primary" disabled={!admin || busy || !create.name.trim()}>Create</button>
          </form>
        </section>

        {/* Upload */}
        <section className="ld-section">
          <h3>Upload a theme file to {screenLabel(here)}</h3>
          <form className="ld-upload" onSubmit={sendUpload}>
            <input ref={fileRef} type="file" accept=".json,.blt,application/json" onChange={(e) => pickFile(e.target.files?.[0])} />
            <input className="pp-input" placeholder="Theme name" maxLength={100} value={upload.name}
              onChange={(e) => setUpload(u => ({ ...u, name: e.target.value }))} />
            <label className="ld-check">
              <input type="checkbox" checked={upload.use} onChange={(e) => setUpload(u => ({ ...u, use: e.target.checked }))} />
              Show it on {here ? 'this screen' : 'all screens'}
            </label>
            <button type="submit" className="et-btn et-primary" disabled={!admin || busy || !upload.content || !upload.name.trim()}>Upload</button>
          </form>
          <small className="ld-hint">A .blt file downloaded from this window, or a .json exported from the editor.</small>
        </section>
      </div>
    </div>
  );
}
