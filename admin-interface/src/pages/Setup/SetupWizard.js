import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { assetUrl, decodeToken } from '../../api';
import { useToast } from '../../components/ToastNotification';
import Icon from '../../components/Icon';
import LogoUpload from '../../components/LogoUpload';
import ScreenPicker, { screenIds } from '../../components/ScreenPicker';
import './SetupWizard.css';

/*
 * Setup wizard: the general configuration of the platform, step by step.
 *
 *  Organisation      company name, site, logo                        (site preferences)
 *  Display screens   screen numbers and names, theme of each screen  (preference display_screens, /display-configs)
 *  Counters          add in bulk, rename, link to a screen, delete   (/counters)
 *  Services          overview, services nobody can serve             (/services)
 *  Agents            add, delete, counter and services               (/agents)
 *  Appearance        theme for all screens, kiosk theme and colour   (/display-configs, touchscreen_theme)
 *  Tickets           printing                                        (site preferences)
 *  Review            what is missing; Finish sets setup_completed_at
 *
 * List steps apply each change at once; form steps save when you leave them (Next / Back / a step).
 */

const host = window.location.hostname;
const SCREEN_APP = `http://${host}:3004`;
const KIOSK_APP = `http://${host}:3003`;
const STEP_KEY = 'setupWizardStep';

const errText = (err, fallback = 'Something went wrong') => {
  const d = err?.response?.data;
  if (typeof d === 'string' && d.trim()) return d;
  return d?.error || d?.message || fallback;
};
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
const parseJson = (value, fallback) => {
  if (value && typeof value === 'object') return value;
  try { return JSON.parse(value) ?? fallback; } catch { return fallback; }
};
const asList = (v) => (Array.isArray(v) ? v : parseJson(v, []));
const savePref = (key, value) => api.put(`/sitepreferences/${encodeURIComponent(key)}`, { value });
const serviceLabel = (s) => s.title_en || s.title_fr || s.title_mg || s.description || `Service ${s.serviceCode}`;
const screenUrl = (id) => `${SCREEN_APP}/?screen=${encodeURIComponent(id)}`;
const isLeaf = (s) => s.hasChild !== 'yes' && s.hasChild !== true;

async function loadAll() {
  const [prefs, screens, counters, agents, services, themes, orphans] = await Promise.all([
    api.get('/sitepreferences'),
    api.get('/display-configs/screens'),
    api.get('/counters'),
    api.get('/agents'),
    api.get('/services'),
    api.get('/display-configs'),
    api.get('/services/analytics/orphans').catch(() => ({ data: { services: [] } })),
  ]);
  return {
    prefs: prefs.data || {},
    screens: screens.data || [],
    counters: counters.data || [],
    agents: (agents.data || []).sort((a, b) => natural(a.agentName, b.agentName)),
    services: services.data || [],
    themes: themes.data || [],
    orphans: orphans.data?.services || [],
  };
}

/* ------------------------------------------------------------------ checks (stepper + review) */

/** Problems per step: { level: 'todo' | 'warn' | 'info', text }. */
function checks(data) {
  const r = { organisation: [], screens: [], counters: [], services: [], agents: [], appearance: [], tickets: [] };
  if (!data) return r;
  const { prefs, screens, counters, agents, services, themes, orphans } = data;

  if (!String(prefs.company || '').trim()) r.organisation.push({ level: 'warn', text: 'The company name is empty.' });
  if (!String(prefs.location || '').trim()) r.organisation.push({ level: 'warn', text: 'The site / branch is empty.' });

  if (!screens.length) r.screens.push({ level: 'todo', text: 'No display screen yet.' });
  screens.filter(s => !s.name).forEach(s => r.screens.push({ level: 'warn', text: `Screen ${s.screenId} has no name.` }));

  if (!counters.length) r.counters.push({ level: 'todo', text: 'No counter yet.' });
  const everywhere = counters.filter(c => c.isActive && !screenIds(c.screenID).length);
  if (everywhere.length && screens.length > 1) {
    r.counters.push({ level: 'info', text: `Calls shown on all screens: ${everywhere.map(c => c.name).join(', ')}.` });
  }

  if (!services.filter(isLeaf).length) r.services.push({ level: 'todo', text: 'No service: the kiosk has nothing to offer.' });
  if (orphans.length) {
    r.services.push({ level: 'warn', text: `No agent serves: ${orphans.map(serviceLabel).join(', ')}.` });
  }

  const staff = agents.filter(a => a.role !== 'admin');
  if (!staff.length) r.agents.push({ level: 'todo', text: 'No agent yet.' });
  const noServices = staff.filter(a => !asList(a.serviceCodeList).length && !asList(a.priorityServiceCodeList).length);
  if (noServices.length) r.agents.push({ level: 'warn', text: `No service to call: ${noServices.map(a => a.agentName).join(', ')}.` });
  const noCounter = staff.filter(a => !a.counterID);
  if (noCounter.length) r.agents.push({ level: 'info', text: `Choose their counter at sign-in: ${noCounter.map(a => a.agentName).join(', ')}.` });

  const sharedInUse = themes.some(t => !t.screenId && t.isActive);
  const bare = screens.filter(s => !themes.some(t => String(t.screenId ?? '') === s.screenId && t.isActive));
  if (!sharedInUse && bare.length) {
    r.appearance.push({ level: 'warn', text: `No theme for all screens: ${bare.map(s => `screen ${s.screenId}`).join(', ')} show the built-in layout.` });
  }
  return r;
}

const STEPS = [
  { id: 'organisation', title: 'Organisation', icon: 'home', desc: 'Company name and site' },
  { id: 'screens', title: 'Display screens', icon: 'monitor', desc: 'Number, name and theme of each screen' },
  { id: 'counters', title: 'Counters', icon: 'desk', desc: 'Guichets, caisses, bureaux…' },
  { id: 'services', title: 'Services', icon: 'layers', desc: 'What customers can ask for' },
  { id: 'agents', title: 'Agents', icon: 'users', desc: 'Who calls the tickets' },
  { id: 'appearance', title: 'Appearance', icon: 'image', desc: 'Screen and kiosk themes' },
  { id: 'tickets', title: 'Tickets & printing', icon: 'ticket', desc: 'Printed ticket' },
  { id: 'review', title: 'Review & finish', icon: 'shield', desc: 'What is left to do' },
];

/* ------------------------------------------------------------------ small parts */

/** Text field that saves on Enter or when it loses focus (if changed). */
function InlineText({ value, onSave, placeholder, maxLength = 100, ariaLabel }) {
  const [text, setText] = useState(value || '');
  useEffect(() => { setText(value || ''); }, [value]);
  const commit = () => {
    const v = text.replace(/\s+/g, ' ').trim();
    if (v !== (value || '')) onSave(v); else setText(value || '');
  };
  return (
    <input className="form-input sw-inline" value={text} placeholder={placeholder} maxLength={maxLength} aria-label={ariaLabel}
      onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(value || ''); } }} />
  );
}

/** Delete button with an inline confirmation. */
function DeleteButton({ label = 'Delete', confirmText, onConfirm, disabled, title }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" className="btn btn-ghost btn-sm sw-danger" disabled={disabled} title={title} onClick={() => setAsking(true)}>{label}</button>;
  }
  return (
    <span className="sw-confirm">
      <button type="button" className="btn btn-danger btn-sm" onClick={() => { setAsking(false); onConfirm(); }}>{confirmText || 'Confirm'}</button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsking(false)}>Cancel</button>
    </span>
  );
}

function Issues({ items }) {
  if (!items?.length) return null;
  return (
    <ul className="sw-issues">
      {items.map((i, n) => (
        <li key={n} className={`sw-issue sw-issue-${i.level}`}>
          <Icon name={i.level === 'info' ? 'chat' : 'alert'} size={14} /> {i.text}
        </li>
      ))}
    </ul>
  );
}

/** Form over site preferences: values, change, and save() for the wizard (true = can leave). */
function usePrefForm(data, reload, toast, fields, okText) {
  const initial = useMemo(
    () => Object.fromEntries(fields.map(f => [f.key, data.prefs[f.key] ?? f.def ?? ''])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.prefs],
  );
  const [values, setValues] = useState(initial);
  useEffect(() => { setValues(initial); }, [initial]);
  const set = (key, value) => setValues(v => ({ ...v, [key]: value }));
  const save = async () => {
    const changed = fields.filter(f => String(values[f.key] ?? '') !== String(initial[f.key] ?? ''));
    if (!changed.length) return true;
    try {
      for (const f of changed) await savePref(f.key, typeof values[f.key] === 'string' ? values[f.key].trim() : values[f.key]);
      toast.success(okText);
      await reload();
      return true;
    } catch (err) {
      toast.error(errText(err, 'Could not save'));
      return false;
    }
  };
  return { values, set, save, dirty: fields.some(f => String(values[f.key] ?? '') !== String(initial[f.key] ?? '')) };
}

/* ------------------------------------------------------------------ steps */

const ORG_FIELDS = [
  { key: 'company', label: 'Company name', placeholder: 'e.g. BlitQ Solutions', help: 'Kiosk header, printed ticket, display screens, admin status bar.' },
  { key: 'location', label: 'Site / branch', placeholder: 'e.g. Analakely, Antananarivo', help: 'Shown with the company name on the kiosk, the ticket and the screens.' },
  { key: 'logo', label: 'Admin logo', placeholder: '/logo.svg', def: '/logo.svg', help: 'Title bar and start page of this admin. Upload a PNG, JPEG or SVG (2 MB max), or enter a web path (/logo.svg) or an http(s) address.' },
];

const OrganisationStep = forwardRef(function OrganisationStep({ data, reload, toast }, ref) {
  const form = usePrefForm(data, reload, toast, ORG_FIELDS, 'Organisation saved');
  useImperativeHandle(ref, () => ({ save: form.save }));
  return (
    <div className="sw-two">
      <div>
        {ORG_FIELDS.map(f => (
          <div className="form-group" key={f.key}>
            <label className="form-label" htmlFor={`sw-${f.key}`}>{f.label}</label>
            {f.key === 'logo' ? (
              <div className="sw-logo-row">
                <input id={`sw-${f.key}`} className="form-input" value={form.values[f.key]} placeholder={f.placeholder} maxLength={255}
                  onChange={(e) => form.set(f.key, e.target.value)} />
                {form.values[f.key] && (
                  <img className="sw-logo-preview" src={assetUrl(form.values[f.key])} alt=""
                    onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} onLoad={(e) => { e.currentTarget.style.visibility = 'visible'; }} />
                )}
                <LogoUpload onUploaded={(url) => form.set(f.key, url)} />
              </div>
            ) : (
              <input id={`sw-${f.key}`} className="form-input" value={form.values[f.key]} placeholder={f.placeholder} maxLength={120}
                onChange={(e) => form.set(f.key, e.target.value)} />
            )}
            <div className="form-help">{f.help}</div>
          </div>
        ))}
      </div>
      <div className="sw-preview" aria-label="Preview">
        <div className="sw-preview-label">Kiosk and ticket header</div>
        <div className="sw-preview-card">
          <strong>{form.values.company || 'Company name'}</strong>
          <span>{form.values.location || 'Site / branch'}</span>
        </div>
      </div>
    </div>
  );
});

function ScreensStep({ data, reload, toast }) {
  const named = useMemo(() => asList(data.prefs.display_screens).filter(s => s && s.id !== undefined && s.id !== null), [data.prefs.display_screens]);
  const nextFree = useMemo(() => {
    const used = new Set(data.screens.map(s => s.screenId));
    let n = 1;
    while (used.has(String(n))) n += 1;
    return String(n);
  }, [data.screens]);
  const [newId, setNewId] = useState('');
  const [newName, setNewName] = useState('');
  const shared = data.themes.filter(t => !t.screenId);
  const sharedActive = shared.find(t => t.isActive);

  const writeNamed = (list) => savePref('display_screens', JSON.stringify([...list].sort((a, b) => natural(a.id, b.id))));

  const rename = async (id, name) => {
    try {
      await writeNamed([...named.filter(s => String(s.id) !== id), { id, name }]);
      await reload();
    } catch (err) { toast.error(errText(err)); }
  };

  const add = async (e) => {
    e.preventDefault();
    const id = (newId || nextFree).trim();
    if (!/^\d{1,4}$/.test(id)) { toast.error('The screen number must be a whole number (it is what agents call to).'); return; }
    if (named.some(s => String(s.id) === id)) { toast.error(`Screen ${id} already exists.`); return; }
    await rename(id, newName.trim() || `Screen ${id}`);
    setNewId(''); setNewName('');
    toast.success(`Screen ${id} added. Open it on the display PC with ${screenUrl(id)}`);
  };

  const remove = async (screen) => {
    try {
      // Take the screen out of the counters' lists (a counter left without screens shows on all)
      for (const c of data.counters.filter(c => screenIds(c.screenID).includes(screen.screenId))) {
        await api.put(`/counters/${c.id}`, { screenID: screenIds(c.screenID).filter(id => id !== screen.screenId).join(',') || null });
      }
      await writeNamed(named.filter(s => String(s.id) !== screen.screenId));
      await reload();
      toast.success(`Screen ${screen.screenId} removed.`);
    } catch (err) { toast.error(errText(err)); }
  };

  const setTheme = async (screen, value) => {
    const active = data.themes.find(t => String(t.screenId ?? '') === screen.screenId && t.isActive);
    try {
      if (value === 'shared') { if (active) await api.put(`/display-configs/${active.id}`, { isActive: false }); }
      else await api.put(`/display-configs/${value}`, { isActive: true });
      await reload();
      toast.success(`Theme of screen ${screen.screenId} changed. The screen follows within 15 seconds.`);
    } catch (err) { toast.error(errText(err)); }
  };

  return (
    <>
      <p className="sw-lead">
        Each display screen has a <strong>number</strong>: counters are linked to it and agents call tickets to it.
        Open the screen on its PC with <code>{SCREEN_APP}/?screen=<em>number</em></code>.
      </p>
      <div className="table-container">
        <table className="table sw-table">
          <thead>
            <tr><th style={{ width: 70 }}>No.</th><th>Name</th><th>Counters</th><th>Theme shown</th><th /></tr>
          </thead>
          <tbody>
            {data.screens.length === 0 && <tr><td colSpan={5} className="sw-empty">No screen yet. Add the first one below.</td></tr>}
            {data.screens.map(s => {
              const own = data.themes.filter(t => String(t.screenId ?? '') === s.screenId).sort((a, b) => natural(a.name, b.name));
              const active = own.find(t => t.isActive);
              return (
                <tr key={s.screenId}>
                  <td><span className="badge badge-primary">{s.screenId}</span></td>
                  <td><InlineText value={s.name} placeholder="Name (e.g. Main hall)" ariaLabel={`Name of screen ${s.screenId}`} onSave={(v) => rename(s.screenId, v)} /></td>
                  <td className="sw-muted">{s.counters.length ? s.counters.join(', ') : '—'}</td>
                  <td>
                    <select className="form-select sw-select" value={active ? String(active.id) : 'shared'} onChange={(e) => setTheme(s, e.target.value)}
                      aria-label={`Theme of screen ${s.screenId}`}>
                      <option value="shared">{sharedActive ? `All-screens theme (${sharedActive.name})` : 'All-screens theme (none: built-in)'}</option>
                      {own.map(t => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
                    </select>
                  </td>
                  <td className="sw-actions">
                    <a className="btn btn-ghost btn-sm" href={screenUrl(s.screenId)} target="_blank" rel="noreferrer" title="Open this screen (its editor makes themes for it)">Open</a>
                    <DeleteButton label="Remove" confirmText={s.counters.length ? `Remove and unlink ${s.counters.length} counter(s)` : 'Remove'}
                      onConfirm={() => remove(s)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <form className="sw-add" onSubmit={add}>
        <div className="form-group">
          <label className="form-label" htmlFor="sw-screen-id">Number</label>
          <input id="sw-screen-id" className="form-input sw-narrow" inputMode="numeric" placeholder={nextFree} value={newId} onChange={(e) => setNewId(e.target.value.replace(/\D/g, ''))} />
        </div>
        <div className="form-group sw-grow">
          <label className="form-label" htmlFor="sw-screen-name">Name</label>
          <input id="sw-screen-name" className="form-input" placeholder="e.g. Main hall, Floor 1, Cash desks" maxLength={60} value={newName} onChange={(e) => setNewName(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-primary">Add screen</button>
      </form>
      <div className="form-help">Themes are made on the screen itself (Open → ✎). Here you choose which one each screen shows.</div>
    </>
  );
}

const COUNTER_TYPES = ['Guichet', 'Caisse', 'Bureau', 'Box', 'Counter'];

function CountersStep({ data, reload, toast }) {
  const [type, setType] = useState('Guichet');
  const [custom, setCustom] = useState('');
  const [from, setFrom] = useState(() => data.counters.length + 1);
  const [count, setCount] = useState(3);
  const [pad, setPad] = useState(false);
  const [screen, setScreen] = useState(() => data.screens[0]?.screenId || null); // "1,3" or null = all screens
  const [busy, setBusy] = useState(false);

  const prefix = (type === 'custom' ? custom : type).trim();
  const names = useMemo(() => {
    const n = Math.max(1, Math.min(50, Number(count) || 1));
    const start = Math.max(0, Number(from) || 1);
    return Array.from({ length: n }, (_, i) => `${prefix} ${pad ? String(start + i).padStart(2, '0') : start + i}`.trim());
  }, [prefix, from, count, pad]);
  const existing = new Set(data.counters.map(c => c.name.toLowerCase()));

  const create = async (e) => {
    e.preventDefault();
    if (!prefix) { toast.error('Choose a name for the counters.'); return; }
    setBusy(true);
    let made = 0; let skipped = 0;
    try {
      for (const name of names) {
        if (existing.has(name.toLowerCase())) { skipped += 1; continue; }
        await api.post('/counters', { name, screenID: screen });
        made += 1;
      }
      toast.success(`${made} counter(s) added${skipped ? `, ${skipped} already existed` : ''}.`);
      setFrom(Number(from) + names.length);
    } catch (err) {
      toast.error(errText(err, 'Could not add the counters'));
    } finally {
      setBusy(false);
      await reload();
    }
  };

  const update = async (c, changes, ok) => {
    try {
      const res = await api.put(`/counters/${c.id}`, changes);
      if (res.data?.released) toast.info?.(`${res.data.released} agent(s) left the counter.`);
      if (ok) toast.success(ok);
      await reload();
    } catch (err) { toast.error(errText(err)); }
  };

  const remove = async (c) => {
    try {
      await api.delete(`/counters/${c.id}`);
      toast.success(`${c.name} deleted.`);
      await reload();
    } catch (err) { toast.error(errText(err)); }
  };

  return (
    <>
      <p className="sw-lead">Counters are where customers are served (guichets, caisses, bureaux…). Each one shows its calls on one or more display screens, or on all of them.</p>
      <form className="sw-card" onSubmit={create}>
        <div className="sw-card-title">Add several counters</div>
        <div className="sw-add">
          <div className="form-group">
            <label className="form-label" htmlFor="sw-ctype">Type</label>
            <select id="sw-ctype" className="form-select" value={type} onChange={(e) => setType(e.target.value)}>
              {COUNTER_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              <option value="custom">Other…</option>
            </select>
          </div>
          {type === 'custom' && (
            <div className="form-group">
              <label className="form-label" htmlFor="sw-ccustom">Name</label>
              <input id="sw-ccustom" className="form-input" placeholder="e.g. Accueil" maxLength={40} value={custom} onChange={(e) => setCustom(e.target.value)} />
            </div>
          )}
          <div className="form-group">
            <label className="form-label" htmlFor="sw-cfrom">From</label>
            <input id="sw-cfrom" className="form-input sw-narrow" type="number" min={0} value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sw-ccount">How many</label>
            <input id="sw-ccount" className="form-input sw-narrow" type="number" min={1} max={50} value={count} onChange={(e) => setCount(e.target.value)} />
          </div>
          <div className="form-group">
            <span className="form-label">Display screens</span>
            <ScreenPicker screens={data.screens} value={screen} onChange={setScreen} allowOther={false} ariaLabel="Screens of the new counters" />
          </div>
          <label className="sw-check"><input type="checkbox" checked={pad} onChange={(e) => setPad(e.target.checked)} /> Two digits (01)</label>
          <button type="submit" className="btn btn-primary" disabled={busy || !prefix}>Add {names.length}</button>
        </div>
        <div className="form-help">
          Will add: {names.map(n => (
            <span key={n} className={`sw-chip ${existing.has(n.toLowerCase()) ? 'is-skip' : ''}`} title={existing.has(n.toLowerCase()) ? 'Already exists' : ''}>{n}</span>
          ))}
        </div>
      </form>

      <div className="table-container">
        <table className="table sw-table">
          <thead><tr><th>Name</th><th>Display screens</th><th>Active</th><th>Agents there now</th><th /></tr></thead>
          <tbody>
            {data.counters.length === 0 && <tr><td colSpan={5} className="sw-empty">No counter yet.</td></tr>}
            {data.counters.map(c => (
              <tr key={c.id} className={c.isActive ? '' : 'sw-inactive'}>
                <td><InlineText value={c.name} maxLength={50} ariaLabel={`Name of ${c.name}`} onSave={(v) => v && update(c, { name: v }, 'Renamed.')} /></td>
                <td>
                  <ScreenPicker screens={data.screens} value={c.screenID} allowOther={false} ariaLabel={`Screens of ${c.name}`}
                    onChange={(v) => update(c, { screenID: v }, `${c.name}: screens changed.`)} />
                </td>
                <td><input type="checkbox" checked={!!c.isActive} aria-label={`${c.name} active`} onChange={(e) => update(c, { isActive: e.target.checked })} /></td>
                <td className="sw-muted">{c.agents?.length ? c.agents.map(a => a.agentName).join(', ') : '—'}</td>
                <td className="sw-actions">
                  <DeleteButton confirmText={c.agents?.length ? `Delete (releases ${c.agents.length} agent)` : `Delete ${c.name}`} onConfirm={() => remove(c)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Company types of the service templates (helpers/serviceTemplates.js COMPANY_TYPES). */
const COMPANY_TYPES = [
  ['telecom', 'Telecom operator'], ['hospital', 'Hospital'], ['bank', 'Bank'], ['public', 'Public service'],
  ['airport', 'Airport'], ['lab', 'Medical analysis center'], ['other', 'Other'],
];

function ServicesStep({ data }) {
  const leaves = data.services.filter(isLeaf);
  const folders = data.services.length - leaves.length;
  return (
    <>
      <p className="sw-lead">Services are the buttons of the kiosk (with sub-menus). Each one needs at least one agent who can call its tickets.</p>
      <div className="sw-stats">
        <div className="sw-stat"><strong>{leaves.length}</strong><span>services</span></div>
        <div className="sw-stat"><strong>{folders}</strong><span>menus</span></div>
        <div className={`sw-stat ${data.orphans.length ? 'is-warn' : ''}`}><strong>{data.orphans.length}</strong><span>without agent</span></div>
      </div>
      {data.orphans.length > 0 && (
        <div className="alert alert-warning">
          Nobody can call these tickets: {data.orphans.map(serviceLabel).join(', ')}. Give them to an agent in the next step or on the Services page.
        </div>
      )}
      <div className="sw-templates">
        <span className="form-label">{data.services.length ? 'Add services from a template' : 'Start from a template'}</span>
        <div className="sw-row">
          {COMPANY_TYPES.map(([id, label]) => (
            <Link key={id} className="btn btn-secondary btn-sm" to={`/service-templates?type=${id}`}>{label}</Link>
          ))}
        </div>
      </div>
      <div className="sw-row">
        <Link className="btn btn-primary" to="/services">Open the Services page</Link>
        <Link className="btn btn-secondary" to="/services/new">Add a service</Link>
      </div>
      <div className="form-help">The Services page has icons, colours, the three languages and sub-menus. Come back here afterwards.</div>
    </>
  );
}

function AgentsStep({ data, reload, toast }) {
  const me = decodeToken(localStorage.getItem('token') || '')?.agentID;
  const leafCodes = useMemo(() => data.services.filter(isLeaf).map(s => s.serviceCode), [data.services]);
  const blank = { agentName: '', password: '', role: 'agent', counters: [], services: 'all' };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const admins = data.agents.filter(a => a.role === 'admin');

  const add = async (e) => {
    e.preventDefault();
    // One allowed counter: the agent sits there now; several or all: chosen at sign-in
    const allowed = form.counters.map(Number);
    const counter = allowed.length === 1 ? data.counters.find(c => c.id === allowed[0]) : null;
    setBusy(true);
    try {
      await api.post('/agents/register', {
        agentName: form.agentName.trim(),
        password: form.password,
        role: form.role,
        roleId: form.role === 'admin' ? 1 : 2,
        serviceCodeList: form.services === 'all' ? leafCodes : [],
        priorityServiceCodeList: [],
        allowedCounters: allowed.length ? allowed : null,
        counterID: counter ? counter.id : null,
        agentCounter: counter ? counter.name : 'none',
        treatPriorityAsRegular: 'no',
      });
      toast.success(`${form.agentName.trim()} added.`);
      setForm(blank);
      await reload();
    } catch (err) {
      toast.error(errText(err, 'Could not add the agent'));
    } finally { setBusy(false); }
  };

  const remove = async (a) => {
    try {
      await api.delete(`/agents/${a.agentID}`);
      toast.success(`${a.agentName} deleted.`);
      await reload();
    } catch (err) { toast.error(errText(err)); }
  };

  return (
    <>
      <p className="sw-lead">Agents sign in to the Agent Caller to call tickets. Administrators can also open this admin.</p>
      <form className="sw-card" onSubmit={add}>
        <div className="sw-card-title">Add an agent</div>
        <div className="sw-add">
          <div className="form-group">
            <label className="form-label" htmlFor="sw-aname">Sign-in name</label>
            <input id="sw-aname" className="form-input" autoComplete="off" maxLength={50} value={form.agentName} onChange={(e) => set('agentName', e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sw-apass">Password</label>
            <input id="sw-apass" className="form-input" type="password" autoComplete="new-password" value={form.password} onChange={(e) => set('password', e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sw-arole">Role</label>
            <select id="sw-arole" className="form-select" value={form.role} onChange={(e) => set('role', e.target.value)}>
              <option value="agent">Agent</option>
              <option value="admin">Administrator</option>
            </select>
          </div>
          <div className="form-group sw-grow">
            <span className="form-label">Allowed counters</span>
            <div className="sw-counter-picks" role="group" aria-label="Allowed counters">
              <label className={`sw-pick ${form.counters.length === 0 ? 'is-on' : ''}`}>
                <input type="checkbox" checked={form.counters.length === 0} onChange={() => set('counters', [])} /> All
              </label>
              {data.counters.filter(c => c.isActive).map(c => {
                const on = form.counters.includes(c.id);
                return (
                  <label key={c.id} className={`sw-pick ${on ? 'is-on' : ''}`}>
                    <input type="checkbox" checked={on}
                      onChange={() => set('counters', on ? form.counters.filter(x => x !== c.id) : [...form.counters, c.id])} />
                    {c.name}
                  </label>
                );
              })}
            </div>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sw-aserv">Services</label>
            <select id="sw-aserv" className="form-select" value={form.services} onChange={(e) => set('services', e.target.value)}>
              <option value="all">All services ({leafCodes.length})</option>
              <option value="none">None for now</option>
            </select>
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy || !form.agentName.trim() || form.password.length < 4}>Add agent</button>
        </div>
        <div className="form-help">
          {form.counters.length === 0 ? 'The agent may sit at any counter (chosen at sign-in).'
            : form.counters.length === 1 ? 'One counter: the agent is placed there directly.'
              : `The agent chooses among ${form.counters.length} counters at sign-in.`}
          {' '}Password: at least 4 characters. Choose services one by one and priority services with Edit.
        </div>
      </form>

      <div className="table-container">
        <table className="table sw-table">
          <thead><tr><th>Name</th><th>Role</th><th>Allowed counters</th><th>At now</th><th>Services</th><th /></tr></thead>
          <tbody>
            {data.agents.map(a => {
              const regular = asList(a.serviceCodeList);
              const priority = asList(a.priorityServiceCodeList);
              const total = new Set([...regular, ...priority]).size;
              const lastAdmin = a.role === 'admin' && admins.length <= 1;
              return (
                <tr key={a.agentID}>
                  <td><strong>{a.agentName}</strong>{a.agentID === me && <span className="sw-muted"> (you)</span>}</td>
                  <td><span className={`badge ${a.role === 'admin' ? 'badge-info' : 'badge-gray'}`}>{a.role === 'admin' ? 'Administrator' : 'Agent'}</span></td>
                  <td className="sw-muted">{Array.isArray(a.allowedCounters)
                    ? (a.allowedCounters.map(id => data.counters.find(c => c.id === id)?.name).filter(Boolean).join(', ') || 'None')
                    : 'All'}</td>
                  <td className="sw-muted">{a.agentCounter && a.agentCounter !== 'none' ? a.agentCounter : '—'}</td>
                  <td>
                    {a.role === 'admin' && !total ? <span className="sw-muted">—</span> : (
                      <span className={total ? '' : 'sw-warn-text'}>{total ? `${total}${priority.length ? ` (${priority.length} priority)` : ''}` : 'None'}</span>
                    )}
                  </td>
                  <td className="sw-actions">
                    <Link className="btn btn-ghost btn-sm" to={`/agents/${a.agentID}`}>Edit</Link>
                    <DeleteButton confirmText={`Delete ${a.agentName}`} onConfirm={() => remove(a)}
                      disabled={a.agentID === me || lastAdmin} title={a.agentID === me ? 'You cannot delete yourself' : lastAdmin ? 'The last administrator cannot be deleted' : undefined} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

const APPEARANCE_FIELDS = [
  { key: 'screen_display_timeout', def: '20' },
];

const AppearanceStep = forwardRef(function AppearanceStep({ data, reload, toast }, ref) {
  const form = usePrefForm(data, reload, toast, APPEARANCE_FIELDS, 'Screen settings saved');
  const kioskTheme = parseJson(data.prefs.touchscreen_theme, null);
  const library = asList(data.prefs.touchscreen_themes).filter(t => t && t.name);
  const currentBrand = kioskTheme?.colors?.brand || data.prefs.touchscreen_brandColor || '#0f5fbf';
  const [kioskPick, setKioskPick] = useState('');
  const [brand, setBrand] = useState(currentBrand);
  useEffect(() => { setBrand(currentBrand); setKioskPick(''); }, [currentBrand, data.prefs.touchscreen_theme]);
  const shared = data.themes.filter(t => !t.screenId).sort((a, b) => natural(a.name, b.name));
  const sharedActive = shared.find(t => t.isActive);

  const saveKiosk = async () => {
    if (!kioskPick && brand.toLowerCase() === currentBrand.toLowerCase()) return true;
    const base = kioskPick ? library.find(t => t.name === kioskPick) : (kioskTheme || { name: 'Custom' });
    const next = { ...base, colors: { ...(base.colors || {}), brand } };
    try {
      await savePref('touchscreen_theme', JSON.stringify(next));
      await savePref('touchscreen_brandColor', brand);
      toast.success('Kiosk theme saved. The kiosk applies it within a minute.');
      await reload();
      return true;
    } catch (err) {
      toast.error(errText(err));
      return false;
    }
  };
  useImperativeHandle(ref, () => ({ save: async () => (await form.save()) && saveKiosk() }));

  const pickShared = async (id) => {
    try {
      if (id) await api.put(`/display-configs/${id}`, { isActive: true });
      else if (sharedActive) await api.put(`/display-configs/${sharedActive.id}`, { isActive: false });
      toast.success('Theme for all screens changed. Screens follow within 15 seconds.');
      await reload();
    } catch (err) { toast.error(errText(err)); }
  };

  return (
    <>
      <section className="sw-card">
        <div className="sw-card-title"><Icon name="monitor" size={16} /> Display screens</div>
        <div className="sw-add">
          <div className="form-group sw-grow">
            <label className="form-label" htmlFor="sw-shared">Theme for all screens</label>
            <select id="sw-shared" className="form-select" value={sharedActive ? String(sharedActive.id) : ''} onChange={(e) => pickShared(e.target.value)}>
              <option value="">Built-in layout</option>
              {shared.map(t => <option key={t.id} value={String(t.id)}>{t.name} ({t.widgetCount} widgets)</option>)}
            </select>
            <div className="form-help">Used by every screen that has no theme of its own (choose those in “Display screens”).</div>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sw-timeout">Call highlight</label>
            <div className="sw-unit">
              <input id="sw-timeout" className="form-input sw-narrow" type="number" min={5} max={600} value={form.values.screen_display_timeout}
                onChange={(e) => form.set('screen_display_timeout', e.target.value)} />
              <span>seconds</span>
            </div>
          </div>
        </div>
        <div className="sw-row">
          <a className="btn btn-secondary" href={SCREEN_APP} target="_blank" rel="noreferrer">Open the screen editor</a>
          <span className="form-help">On the screen: ✎ → theme name → New theme / Upload a file.</span>
        </div>
      </section>

      <section className="sw-card">
        <div className="sw-card-title"><Icon name="kiosk" size={16} /> Kiosk</div>
        <div className="sw-add">
          <div className="form-group sw-grow">
            <label className="form-label" htmlFor="sw-kiosk">Kiosk theme</label>
            <select id="sw-kiosk" className="form-select" value={kioskPick} onChange={(e) => {
              setKioskPick(e.target.value);
              const t = library.find(x => x.name === e.target.value);
              if (t?.colors?.brand) setBrand(t.colors.brand);
            }}>
              <option value="">{kioskTheme ? `Keep “${kioskTheme.name || 'current'}”` : 'Default theme'}</option>
              {library.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
            </select>
            <div className="form-help">Themes saved on the kiosk (⋮ → Appearance). The full editor is on the kiosk.</div>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sw-brand">Brand colour</label>
            <div className="sw-unit">
              <input id="sw-brand" type="color" className="sw-color" value={brand} onChange={(e) => setBrand(e.target.value)} />
              <code>{brand}</code>
            </div>
          </div>
        </div>
        <div className="sw-row">
          <a className="btn btn-secondary" href={KIOSK_APP} target="_blank" rel="noreferrer">Open the kiosk</a>
        </div>
      </section>
    </>
  );
});

const TICKET_FIELDS = [
  { key: 'touchscreen_ticketAutoPrint', def: 'true' },
  { key: 'touchscreen_ticketPrinterName', def: '' },
  { key: 'touchscreen_ticketPaperWidth', def: '88' },
  { key: 'touchscreen_ticketThanksText', def: 'Thank you for waiting' },
  { key: 'touchscreen_ticketAutoCloseDelay', def: '5' },
];

const TicketsStep = forwardRef(function TicketsStep({ data, reload, toast }, ref) {
  const form = usePrefForm(data, reload, toast, TICKET_FIELDS, 'Ticket settings saved');
  useImperativeHandle(ref, () => ({ save: form.save }));
  const v = form.values;
  const printing = v.touchscreen_ticketAutoPrint !== 'false';
  return (
    <div className="sw-two">
      <div>
        <label className="sw-check sw-check-lg">
          <input type="checkbox" checked={printing} onChange={(e) => form.set('touchscreen_ticketAutoPrint', e.target.checked ? 'true' : 'false')} />
          Print a ticket for each customer
        </label>
        <div className="form-help">Off: the kiosk only shows the number on screen.</div>
        <div className="form-group">
          <label className="form-label" htmlFor="sw-printer">Printer name</label>
          <input id="sw-printer" className="form-input" disabled={!printing} placeholder="Windows default printer" value={v.touchscreen_ticketPrinterName}
            onChange={(e) => form.set('touchscreen_ticketPrinterName', e.target.value)} />
          <div className="form-help">Exact name as in Windows → Printers. Empty = default printer of the kiosk PC.</div>
        </div>
        <div className="sw-add">
          <div className="form-group">
            <label className="form-label" htmlFor="sw-paper">Paper width</label>
            <div className="sw-unit">
              <input id="sw-paper" className="form-input sw-narrow" type="number" min={40} max={120} disabled={!printing} value={v.touchscreen_ticketPaperWidth}
                onChange={(e) => form.set('touchscreen_ticketPaperWidth', e.target.value)} />
              <span>mm</span>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sw-close">Ticket shown for</label>
            <div className="sw-unit">
              <input id="sw-close" className="form-input sw-narrow" type="number" min={1} max={60} value={v.touchscreen_ticketAutoCloseDelay}
                onChange={(e) => form.set('touchscreen_ticketAutoCloseDelay', e.target.value)} />
              <span>s</span>
            </div>
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="sw-thanks">Message at the bottom</label>
          <input id="sw-thanks" className="form-input" maxLength={120} value={v.touchscreen_ticketThanksText}
            onChange={(e) => form.set('touchscreen_ticketThanksText', e.target.value)} />
        </div>
        <div className="form-help">Fonts and lines of the ticket: <Link to="/preferences">Preferences</Link>.</div>
      </div>
      <div className="sw-preview" aria-label="Ticket preview">
        <div className="sw-preview-label">Ticket</div>
        <div className="sw-ticket">
          <strong>{data.prefs.company || 'Company'}</strong>
          <span>{data.prefs.location || 'Site'}</span>
          <span className="sw-ticket-number">A001</span>
          <span>{serviceLabel(data.services.find(isLeaf) || { serviceCode: 1 })}</span>
          <em>{v.touchscreen_ticketThanksText}</em>
        </div>
      </div>
    </div>
  );
});

function ReviewStep({ data, all, goTo, onFinish, finishing }) {
  const total = Object.values(all).flat().filter(i => i.level !== 'info').length;
  const done = data.prefs.setup_completed_at;
  return (
    <>
      <div className="sw-stats">
        <div className="sw-stat"><strong>{data.screens.length}</strong><span>screens</span></div>
        <div className="sw-stat"><strong>{data.counters.filter(c => c.isActive).length}</strong><span>counters</span></div>
        <div className="sw-stat"><strong>{data.services.filter(isLeaf).length}</strong><span>services</span></div>
        <div className="sw-stat"><strong>{data.agents.filter(a => a.role !== 'admin').length}</strong><span>agents</span></div>
      </div>
      <ul className="sw-review">
        {STEPS.filter(s => s.id !== 'review').map((s, i) => {
          const items = all[s.id] || [];
          const bad = items.filter(x => x.level !== 'info');
          return (
            <li key={s.id} className={bad.length ? 'is-warn' : 'is-ok'}>
              <div className="sw-review-head">
                <span className="sw-review-mark">{bad.length ? '!' : '✓'}</span>
                <strong>{s.title}</strong>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => goTo(i)}>{bad.length ? 'Fix' : 'Change'}</button>
              </div>
              <Issues items={items} />
            </li>
          );
        })}
      </ul>
      <div className="sw-finish">
        {total === 0 ? <span>Everything is set up.</span> : <span>{total} point(s) to check. You can finish now and come back later.</span>}
        <button type="button" className="btn btn-primary btn-lg" disabled={finishing} onClick={onFinish}>Finish setup</button>
      </div>
      {done && <div className="form-help">Last finished on {new Date(done).toLocaleString()}.</div>}
    </>
  );
}

/* ------------------------------------------------------------------ wizard */

const SetupWizard = () => {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const stableToast = useMemo(() => ({
    success: (m) => toastRef.current.success(m),
    error: (m) => toastRef.current.error(m),
    info: (m) => (toastRef.current.info || toastRef.current.success)(m),
  }), []);
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [step, setStep] = useState(() => Math.min(STEPS.length - 1, Math.max(0, Number(sessionStorage.getItem(STEP_KEY)) || 0)));
  const [moving, setMoving] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const stepRef = useRef(null);

  const reload = useCallback(async () => {
    try {
      setData(await loadAll());
      setLoadError(null);
    } catch (err) {
      setLoadError(errText(err, 'Could not load the configuration'));
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { sessionStorage.setItem(STEP_KEY, String(step)); }, [step]);

  const all = useMemo(() => checks(data), [data]);

  /** Leave the current step (saving its form first). */
  const goTo = async (to) => {
    if (to === step || moving) return;
    setMoving(true);
    const ok = stepRef.current?.save ? await stepRef.current.save() : true;
    setMoving(false);
    if (ok === false) return;
    stepRef.current = null;
    setStep(to);
    document.querySelector('.content-area, main')?.scrollTo?.({ top: 0 });
  };

  const finish = async () => {
    setFinishing(true);
    try {
      await savePref('setup_completed_at', new Date().toISOString());
      sessionStorage.removeItem(STEP_KEY);
      toast.success('Setup finished. You can open the wizard again from Administration → Setup Wizard.');
      navigate('/');
    } catch (err) {
      toast.error(errText(err));
    } finally { setFinishing(false); }
  };

  const current = STEPS[step];
  const props = { data, reload, toast: stableToast };

  return (
    <div className="page setup-wizard">
      <div className="page-header">
        <div>
          <h1 className="page-title">Setup wizard</h1>
          <p className="page-subtitle">General configuration of the platform, step by step. Changes are saved as you go.</p>
        </div>
      </div>

      {loadError && <div className="alert alert-error">{loadError} <button type="button" className="btn btn-sm btn-secondary" onClick={reload}>Retry</button></div>}

      <div className="sw-layout">
        <nav className="sw-steps" aria-label="Setup steps">
          {STEPS.map((s, i) => {
            const bad = (all[s.id] || []).filter(x => x.level !== 'info').length;
            return (
              <button type="button" key={s.id} className={`sw-step ${i === step ? 'is-current' : ''}`} onClick={() => goTo(i)} aria-current={i === step ? 'step' : undefined}>
                <span className={`sw-step-num ${s.id !== 'review' && data ? (bad ? 'is-warn' : 'is-ok') : ''}`}>
                  {s.id !== 'review' && data ? (bad ? '!' : '✓') : i + 1}
                </span>
                <span className="sw-step-text">
                  <strong>{s.title}</strong>
                  <small>{s.desc}</small>
                </span>
              </button>
            );
          })}
        </nav>

        <section className="card sw-main">
          <div className="sw-main-head">
            <span className="sw-main-icon"><Icon name={current.icon} size={20} /></span>
            <div>
              <div className="sw-main-step">Step {step + 1} of {STEPS.length}</div>
              <h2>{current.title}</h2>
            </div>
          </div>

          <div className="sw-body">
            {!data ? (
              <div className="loading-container"><div className="spinner" /></div>
            ) : (
              <>
                {current.id !== 'review' && <Issues items={all[current.id]} />}
                {current.id === 'organisation' && <OrganisationStep ref={stepRef} {...props} />}
                {current.id === 'screens' && <ScreensStep {...props} />}
                {current.id === 'counters' && <CountersStep {...props} />}
                {current.id === 'services' && <ServicesStep {...props} />}
                {current.id === 'agents' && <AgentsStep {...props} />}
                {current.id === 'appearance' && <AppearanceStep ref={stepRef} {...props} />}
                {current.id === 'tickets' && <TicketsStep ref={stepRef} {...props} />}
                {current.id === 'review' && <ReviewStep data={data} all={all} goTo={goTo} onFinish={finish} finishing={finishing} />}
              </>
            )}
          </div>

          <div className="sw-footer">
            <button type="button" className="btn btn-secondary" disabled={step === 0 || moving} onClick={() => goTo(step - 1)}>Back</button>
            <span className="sw-muted">{current.desc}</span>
            {step < STEPS.length - 1 && (
              <button type="button" className="btn btn-primary" disabled={moving || !data} onClick={() => goTo(step + 1)}>
                {moving ? 'Saving…' : 'Next'} <Icon name="arrowRight" size={14} />
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

export default SetupWizard;
