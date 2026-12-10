import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../../api';
import { useToast } from '../../components/ToastNotification';
import { SERVICE_ICONS, ServiceChip, AUTO_COLOR } from '../../components/ServiceIcons';
import './ServiceTemplates.css';

/*
 * Service templates: ready-made service lists (kiosk menus) per type of company.
 * Built-in ones (telecom, hospital, bank, public service, airport, medical lab, other) are read
 * only; administrators make their own (new, duplicate, from the current services, uploaded file).
 * Applying adds the missing services or replaces all of them. Backend: routes/serviceTemplates.js.
 */

const errorText = (err, fallback) => err?.response?.data?.error || err?.message || fallback;
const LANGS = [['fr', 'FR'], ['mg', 'MG'], ['en', 'EN']];
const apiBase = api.defaults.baseURL;

let keySeq = 0;
const newKey = () => `n${++keySeq}`;
const blankNode = () => ({ key: newKey(), title: { fr: '', mg: '', en: '' }, description: { fr: '', mg: '', en: '' }, prefix: '', picture: '', color: '', display: 'list', sla: '', children: [] });

/** Template nodes -> editor nodes (with keys and every field present). */
const toEdit = (nodes = []) => nodes.map(n => ({
  ...blankNode(),
  title: { fr: '', mg: '', en: '', ...n.title },
  description: { fr: '', mg: '', en: '', ...(n.description || {}) },
  prefix: n.prefix || '', picture: n.picture || '', color: n.color || '', display: n.display || 'list', sla: n.sla || '',
  children: toEdit(n.children),
}));
/** Editor nodes -> template nodes (the server drops empty values). */
const fromEdit = (nodes) => nodes.map(({ key, children, ...n }) => ({ ...n, ...(children.length ? { children: fromEdit(children) } : {}) }));

const countNodes = (nodes = []) => nodes.reduce((sum, n) => sum + 1 + countNodes(n.children), 0);
const labelOf = (n, lang) => n.title[lang] || n.title.fr || n.title.en || n.title.mg || '';
const chipService = (n, i) => ({
  serviceCode: i, title_fr: n.title.fr, title_mg: n.title.mg, title_en: n.title.en,
  picturePath: n.picture || '', pictureColor: n.color || AUTO_COLOR,
});

/** Applies `fn(siblings, index)` to the sibling list holding `key`, anywhere in the tree. */
const editSiblings = (nodes, key, fn) => {
  const i = nodes.findIndex(n => n.key === key);
  if (i >= 0) return fn(nodes, i);
  return nodes.map(n => (n.children.length ? { ...n, children: editSiblings(n.children, key, fn) } : n));
};

async function downloadTemplate(id, toast) {
  try {
    const res = await api.get(`/service-templates/${encodeURIComponent(id)}/file`, { responseType: 'blob' });
    const name = /filename="([^"]+)"/.exec(res.headers['content-disposition'] || '')?.[1] || 'blitqs-services.json';
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    toast.error(errorText(err, 'Download failed'));
  }
}

/* ------------------------------------------------------------------ tree (read only) */

const TreeView = ({ nodes, lang, path = '', skip, onToggle, disabled = false }) => (
  <ul className="stp-tree">
    {nodes.map((n, i) => {
      const at = path ? `${path}.${i}` : String(i);
      const off = disabled || (skip ? skip.has(at) : false);
      const kids = n.children || [];
      return (
        <li key={at} className={off ? 'is-off' : ''}>
          <div className="stp-node">
            {skip && (
              <input type="checkbox" checked={!off} disabled={disabled} onChange={() => onToggle(at)} aria-label={`Include ${labelOf(n, lang)}`} />
            )}
            <ServiceChip service={chipService(n, i)} apiBase={apiBase} size={26} isFolder={kids.length > 0} />
            <span className="stp-node-title">{labelOf(n, lang) || <em className="stp-muted">No title in {lang.toUpperCase()}</em>}</span>
            {n.prefix && <span className="badge badge-gray stp-prefix" title="Ticket number prefix">{n.prefix}</span>}
            {kids.length > 0 && <span className="stp-muted">{kids.length} sub-service{kids.length > 1 ? 's' : ''}</span>}
          </div>
          {kids.length > 0 && <TreeView nodes={kids} lang={lang} path={at} skip={skip} onToggle={onToggle} disabled={off} />}
        </li>
      );
    })}
  </ul>
);

const LangTabs = ({ lang, setLang }) => (
  <div className="stp-langs" role="tablist" aria-label="Language">
    {LANGS.map(([id, label]) => (
      <button key={id} type="button" role="tab" aria-selected={lang === id} className={`stp-lang ${lang === id ? 'is-active' : ''}`} onClick={() => setLang(id)}>{label}</button>
    ))}
  </div>
);

/* ------------------------------------------------------------------ apply dialog */

const ApplyDialog = ({ template, onClose }) => {
  const toast = useToast();
  const [mode, setMode] = useState('add');
  const [skip, setSkip] = useState(() => new Set());
  const [lang, setLang] = useState('fr');
  const [plan, setPlan] = useState(null);
  const [checking, setChecking] = useState(true);
  const [confirmWord, setConfirmWord] = useState('');
  const [phase, setPhase] = useState('choose'); // choose | applying | done
  const [done, setDone] = useState(null);

  const body = useCallback((dryRun) => ({ mode, skip: [...skip], dryRun }), [mode, skip]);

  useEffect(() => {
    let alive = true;
    setChecking(true);
    api.post(`/service-templates/${encodeURIComponent(template.id)}/apply`, body(true))
      .then(r => { if (alive) setPlan(r.data); })
      .catch(err => { if (alive) toast.error(errorText(err, 'Could not check the template')); })
      .finally(() => { if (alive) setChecking(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template.id, body]);

  const toggle = (at) => setSkip(prev => {
    const next = new Set(prev);
    if (next.has(at)) next.delete(at); else next.add(at);
    return next;
  });

  const apply = async () => {
    setPhase('applying');
    try {
      const r = await api.post(`/service-templates/${encodeURIComponent(template.id)}/apply`, body(false));
      setDone(r.data);
      setPhase('done');
      toast.success(`${r.data.create} service${r.data.create === 1 ? '' : 's'} created`);
    } catch (err) {
      toast.error(errorText(err, 'Applying the template failed'));
      setPhase('choose');
    }
  };

  const busy = phase === 'applying';
  const close = () => { if (!busy) onClose(phase === 'done'); };
  const needsWord = mode === 'replace';
  const canApply = plan && !checking && !plan.blocked && plan.create + plan.reuse > 0 && (!needsWord || confirmWord.trim().toUpperCase() === 'REPLACE');

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal stp-modal" role="dialog" aria-modal="true" aria-labelledby="stp-apply-title">
        <div className="modal-header">
          <h2 className="modal-title" id="stp-apply-title">Apply “{template.name}”</h2>
          <button type="button" className="modal-close" onClick={close} aria-label="Close">✕</button>
        </div>

        {phase === 'done' && done ? (
          <div className="modal-body">
            <div className="alert alert-success">
              {done.create} service{done.create === 1 ? '' : 's'} created{done.reuse ? `, ${done.reuse} already there` : ''}
              {done.remove ? `, ${done.remove} old service${done.remove === 1 ? '' : 's'} removed` : ''}.
              {done.backup && <> A backup was saved first: <code>{done.backup}</code>.</>}
            </div>
            <p className="stp-lead">
              Next: give the services to agents (Agents page or the service editor) so their tickets can be called.
              Check the ticket numbering if you want the prefixes (Numbering &amp; tokens).
            </p>
          </div>
        ) : (
          <div className="modal-body">
            <div className="stp-modes" role="radiogroup" aria-label="How to apply">
              <label className={`stp-mode ${mode === 'add' ? 'is-active' : ''}`}>
                <input type="radio" name="stp-mode" checked={mode === 'add'} onChange={() => setMode('add')} disabled={busy} />
                <span>
                  <strong>Add to the current services</strong>
                  <span className="stp-muted">Creates what is missing. A service with the same title in the same place is kept as it is.</span>
                </span>
              </label>
              <label className={`stp-mode ${mode === 'replace' ? 'is-active' : ''}`}>
                <input type="radio" name="stp-mode" checked={mode === 'replace'} onChange={() => setMode('replace')} disabled={busy} />
                <span>
                  <strong>Replace all services</strong>
                  <span className="stp-muted">Deletes every current service, then creates the template's. Past tickets stay in the history.</span>
                </span>
              </label>
            </div>

            <div className="stp-apply-tree-head">
              <span className="form-label">Services to create (untick to leave out)</span>
              <LangTabs lang={lang} setLang={setLang} />
            </div>
            <div className="stp-apply-tree">
              <TreeView nodes={template.services} lang={lang} skip={skip} onToggle={toggle} />
            </div>

            <div className="stp-plan" aria-live="polite">
              {checking || !plan ? (
                <span className="stp-muted"><span className="spinner spinner-sm" /> Checking…</span>
              ) : (
                <>
                  <span className="badge badge-success">{plan.create} to create</span>
                  {plan.mode === 'add' && <span className="badge badge-info">{plan.reuse} already there</span>}
                  {plan.mode === 'replace' && <span className="badge badge-danger">{plan.remove} to delete</span>}
                </>
              )}
            </div>
            {plan && !checking && plan.blocked && <div className="alert alert-warning">{plan.blocked}</div>}
            {plan && !checking && mode === 'replace' && !plan.blocked && (
              <div className="alert alert-warning">
                All {plan.remove} current service{plan.remove === 1 ? '' : 's'} will be deleted
                {plan.agents ? ` and the service lists of ${plan.agents} agent${plan.agents === 1 ? '' : 's'} emptied` : ''}.
                A configuration backup is saved first (Data Tools › Backups).
                <label className="stp-confirm">
                  Type <strong>REPLACE</strong> to confirm
                  <input className="form-input" value={confirmWord} onChange={(e) => setConfirmWord(e.target.value)} disabled={busy} autoComplete="off" />
                </label>
              </div>
            )}
          </div>
        )}

        <div className="modal-footer">
          {phase === 'done' ? (
            <>
              <Link className="btn btn-secondary" to="/services">Open the Services page</Link>
              <button type="button" className="btn btn-primary" onClick={close}>Close</button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>Cancel</button>
              <button type="button" className={`btn ${mode === 'replace' ? 'btn-danger' : 'btn-primary'}`} onClick={apply} disabled={!canApply || busy}>
                {busy ? 'Applying…' : mode === 'replace' ? 'Replace services' : `Create ${plan?.create ?? ''} service${plan?.create === 1 ? '' : 's'}`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ editor */

const NodeEditor = ({ nodes, lang, depth, ops }) => nodes.map((n, i) => {
  const icon = /^icon:/.test(n.picture) ? n.picture : '';
  const otherPicture = n.picture && !icon ? n.picture : '';
  return (
    <div key={n.key} className="stp-ed-item">
      <div className="stp-ed-node" style={{ paddingLeft: depth * 28 }}>
        <ServiceChip service={chipService(n, i)} apiBase={apiBase} size={28} isFolder={n.children.length > 0} />
        <input
          className="form-input stp-ed-title"
          value={n.title[lang]}
          placeholder={`Title (${lang.toUpperCase()})${lang !== 'fr' && n.title.fr ? ` — ${n.title.fr}` : ''}`}
          maxLength={255}
          onChange={(e) => ops.change(n.key, { title: { ...n.title, [lang]: e.target.value } })}
          aria-label={`Title in ${lang.toUpperCase()}`}
        />
        <input
          className="form-input stp-ed-prefix"
          value={n.prefix}
          placeholder="Prefix"
          title="Ticket number prefix: 1 to 3 letters (empty = the parent's)"
          maxLength={3}
          onChange={(e) => ops.change(n.key, { prefix: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })}
          aria-label="Ticket prefix"
        />
        <select className="form-select stp-ed-icon" value={n.picture} onChange={(e) => ops.change(n.key, { picture: e.target.value })} aria-label="Icon">
          <option value="">Automatic icon</option>
          {SERVICE_ICONS.map(ic => <option key={ic.name} value={`icon:${ic.name}`}>{ic.label}</option>)}
          {otherPicture && <option value={otherPicture}>Image</option>}
        </select>
        <span className={`stp-ed-color ${!n.color || n.color.toLowerCase() === AUTO_COLOR ? 'is-auto' : ''}`}>
          <input type="color" value={n.color || AUTO_COLOR} onChange={(e) => ops.change(n.key, { color: e.target.value })} aria-label="Color" title="Tile color (faded = automatic)" />
          {n.color && n.color.toLowerCase() !== AUTO_COLOR && (
            <button type="button" className="stp-ed-auto" onClick={() => ops.change(n.key, { color: '' })} title="Automatic color">auto</button>
          )}
        </span>
        {n.children.length > 0 ? (
          <select className="form-select stp-ed-display" value={n.display} onChange={(e) => ops.change(n.key, { display: e.target.value })} aria-label="Sub-menu layout">
            <option value="list">List</option>
            <option value="grid">Grid</option>
          </select>
        ) : <span className="stp-ed-display" />}
        <span className="stp-ed-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => ops.move(n.key, -1)} disabled={i === 0} title="Move up" aria-label="Move up">↑</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => ops.move(n.key, 1)} disabled={i === nodes.length - 1} title="Move down" aria-label="Move down">↓</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => ops.addChild(n.key)} disabled={depth >= 4} title="Add a sub-service">+ Sub</button>
          <button type="button" className="btn btn-ghost btn-sm stp-danger" onClick={() => ops.remove(n.key)} title="Remove (with its sub-services)" aria-label="Remove">✕</button>
        </span>
      </div>
      {n.children.length > 0 && <NodeEditor nodes={n.children} lang={lang} depth={depth + 1} ops={ops} />}
    </div>
  );
});

const TemplateEditor = ({ id, initial, companyTypes, onCancel, onSaved }) => {
  const toast = useToast();
  const [name, setName] = useState(initial.name || '');
  const [companyType, setCompanyType] = useState(initial.companyType || 'other');
  const [description, setDescription] = useState(initial.description || '');
  const [services, setServices] = useState(() => (initial.services?.length ? toEdit(initial.services) : [blankNode()]));
  const [lang, setLang] = useState('fr');
  const [saving, setSaving] = useState(false);

  const ops = useMemo(() => ({
    change: (key, patch) => setServices(s => editSiblings(s, key, (list, i) => list.map((n, j) => (j === i ? { ...n, ...patch } : n)))),
    remove: (key) => setServices(s => editSiblings(s, key, (list, i) => list.filter((_, j) => j !== i))),
    move: (key, dir) => setServices(s => editSiblings(s, key, (list, i) => {
      const j = i + dir;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    })),
    addChild: (key) => setServices(s => editSiblings(s, key, (list, i) => list.map((n, j) => (j === i ? { ...n, children: [...n.children, blankNode()] } : n)))),
  }), []);

  const save = async () => {
    if (!name.trim()) { toast.error('Give the template a name'); return; }
    if (!services.length) { toast.error('Add at least one service'); return; }
    setSaving(true);
    try {
      const payload = { name, companyType, description, services: fromEdit(services) };
      const r = id ? await api.put(`/service-templates/${encodeURIComponent(id)}`, payload) : await api.post('/service-templates', payload);
      toast.success('Template saved');
      onSaved(r.data);
    } catch (err) {
      toast.error(errorText(err, 'Saving the template failed'));
      setSaving(false);
    }
  };

  const total = countNodes(services);
  return (
    <div className="card stp-editor">
      <div className="stp-detail-head">
        <h2 className="stp-detail-title">{id ? 'Edit template' : 'New template'}</h2>
        <div className="stp-detail-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={saving}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save template'}</button>
        </div>
      </div>
      <div className="stp-ed-fields">
        <div className="form-group">
          <label className="form-label" htmlFor="stp-name">Name</label>
          <input id="stp-name" className="form-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bank — small branch" />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="stp-type">Type of company</label>
          <select id="stp-type" className="form-select" value={companyType} onChange={(e) => setCompanyType(e.target.value)}>
            {companyTypes.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </div>
        <div className="form-group stp-ed-desc">
          <label className="form-label" htmlFor="stp-desc">Description</label>
          <input id="stp-desc" className="form-input" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} placeholder="What this template is for" />
        </div>
      </div>
      <div className="stp-apply-tree-head">
        <span className="form-label">Services ({total}) — titles in each language</span>
        <LangTabs lang={lang} setLang={setLang} />
      </div>
      <div className="stp-ed-tree">
        <NodeEditor nodes={services} lang={lang} depth={0} ops={ops} />
        <button type="button" className="btn btn-secondary stp-ed-add" onClick={() => setServices(s => [...s, blankNode()])}>+ Add a service</button>
      </div>
      <p className="form-help">
        Each service needs a title in at least one language (the kiosk shows the others' title when one is missing).
        The prefix is used only with the prefixed numbering choices; a sub-service without one takes its parent's.
      </p>
    </div>
  );
};

/* ------------------------------------------------------------------ page */

const ServiceTemplates = () => {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [companyTypes, setCompanyTypes] = useState([]);
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);
  const [lang, setLang] = useState('fr');
  const [editing, setEditing] = useState(null); // { id|null, initial }
  const [applying, setApplying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileInput = useRef(null);
  const typeFilter = params.get('type') || '';
  const selectedId = params.get('id') || '';

  const typeLabel = useCallback((id) => companyTypes.find(t => t.id === id)?.label || id, [companyTypes]);
  const select = useCallback((id, type = typeFilter) => {
    const next = {};
    if (type) next.type = type;
    if (id) next.id = id;
    setParams(next, { replace: true });
  }, [setParams, typeFilter]);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/service-templates');
      setCompanyTypes(r.data.companyTypes || []);
      setList(r.data.templates || []);
      return r.data.templates || [];
    } catch (err) {
      toast.error(errorText(err, 'Could not load the templates'));
      return [];
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => list.filter(t => !typeFilter || t.companyType === typeFilter), [list, typeFilter]);

  // Select the first template of the list when none (or a hidden one) is selected
  useEffect(() => {
    if (loading || editing) return;
    if (!selectedId || !shown.some(t => t.id === selectedId)) {
      if (shown.length) select(shown[0].id);
      else setDetail(null);
    }
  }, [loading, editing, selectedId, shown, select]);

  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    let alive = true;
    api.get(`/service-templates/${encodeURIComponent(selectedId)}`)
      .then(r => { if (alive) setDetail(r.data); })
      .catch(err => { if (alive) { setDetail(null); toast.error(errorText(err, 'Could not load the template')); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const counts = useMemo(() => {
    const c = {};
    list.forEach(t => { c[t.companyType] = (c[t.companyType] || 0) + 1; });
    return c;
  }, [list]);

  const startNew = () => setEditing({ id: null, initial: { companyType: typeFilter || 'other', services: [] } });
  const startFromCurrent = async () => {
    try {
      const r = await api.get('/service-templates/current');
      if (!r.data.services.length) { toast.error('There are no services yet'); return; }
      setEditing({ id: null, initial: { name: 'My services', companyType: typeFilter || 'other', description: 'Saved from the current services', services: r.data.services } });
    } catch (err) {
      toast.error(errorText(err, 'Could not read the services'));
    }
  };
  const duplicate = () => detail && setEditing({ id: null, initial: { ...detail, name: `${detail.name} (copy)` } });
  const edit = () => detail && setEditing({ id: detail.id, initial: detail });

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      let data;
      try {
        data = JSON.parse((await file.text()).replace(/^﻿/, ''));
      } catch {
        throw new Error('This is not a template file (JSON expected)');
      }
      const r = await api.post('/service-templates', data);
      toast.success(`Template “${r.data.name}” added`);
      await load();
      select(r.data.id, '');
    } catch (err) {
      toast.error(errorText(err, 'Could not add the template'));
    }
  };

  const onSaved = async (saved) => {
    setEditing(null);
    await load();
    setDetail(saved);
    select(saved.id, typeFilter && typeFilter !== saved.companyType ? '' : typeFilter);
  };

  const doDelete = async () => {
    try {
      await api.delete(`/service-templates/${encodeURIComponent(detail.id)}`);
      toast.success('Template deleted');
      setConfirmDelete(false);
      await load();
      select('');
    } catch (err) {
      toast.error(errorText(err, 'Deleting failed'));
    }
  };

  return (
    <div className="page stp-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Service templates</h1>
          <p className="page-subtitle">Ready-made service lists for a type of company. Apply one to fill the kiosk menu, then adjust it on the Services page.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-ghost" onClick={() => fileInput.current?.click()} disabled={!!editing}>Upload file…</button>
          <button type="button" className="btn btn-secondary" onClick={startFromCurrent} disabled={!!editing}>From current services</button>
          <button type="button" className="btn btn-primary" onClick={startNew} disabled={!!editing}>+ New template</button>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={onFile} />
        </div>
      </div>

      <div className="stp-types" role="tablist" aria-label="Type of company">
        <button type="button" role="tab" aria-selected={!typeFilter} className={`stp-type ${!typeFilter ? 'is-active' : ''}`} onClick={() => select('', '')} disabled={!!editing}>
          All <span className="stp-count">{list.length}</span>
        </button>
        {companyTypes.map(t => (
          <button key={t.id} type="button" role="tab" aria-selected={typeFilter === t.id} className={`stp-type ${typeFilter === t.id ? 'is-active' : ''}`} onClick={() => select('', t.id)} disabled={!!editing}>
            {t.label} <span className="stp-count">{counts[t.id] || 0}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="loading-container"><span className="spinner" /></div>
      ) : editing ? (
        <TemplateEditor id={editing.id} initial={editing.initial} companyTypes={companyTypes} onCancel={() => setEditing(null)} onSaved={onSaved} />
      ) : (
        <div className="stp-layout">
          <div className="card stp-list">
            {shown.length === 0 && (
              <div className="stp-empty">
                No template for this type yet.
                <button type="button" className="btn btn-secondary btn-sm" onClick={startNew}>+ New template</button>
              </div>
            )}
            {shown.map(t => (
              <button key={t.id} type="button" className={`stp-item ${t.id === selectedId ? 'is-selected' : ''}`} onClick={() => select(t.id)}>
                <span className="stp-item-name">{t.name}</span>
                <span className="stp-item-meta">
                  <span className={`badge ${t.builtIn ? 'badge-gray' : 'badge-primary'}`}>{t.builtIn ? 'Built-in' : 'Custom'}</span>
                  {!typeFilter && <span>{typeLabel(t.companyType)}</span>}
                  <span>{t.serviceCount} services</span>
                </span>
              </button>
            ))}
          </div>

          <div className="card stp-detail">
            {!detail ? (
              <div className="stp-empty">Choose a template.</div>
            ) : (
              <>
                <div className="stp-detail-head">
                  <div>
                    <h2 className="stp-detail-title">{detail.name}</h2>
                    <div className="stp-item-meta">
                      <span className={`badge ${detail.builtIn ? 'badge-gray' : 'badge-primary'}`}>{detail.builtIn ? 'Built-in' : 'Custom'}</span>
                      <span>{typeLabel(detail.companyType)}</span>
                      <span>{countNodes(detail.services)} services</span>
                      {detail.updatedAt && <span>Saved {new Date(detail.updatedAt).toLocaleString()}{detail.by ? ` by ${detail.by}` : ''}</span>}
                    </div>
                  </div>
                  <div className="stp-detail-actions">
                    <button type="button" className="btn btn-primary" onClick={() => setApplying(true)}>Apply…</button>
                    <button type="button" className="btn btn-secondary" onClick={duplicate}>Duplicate</button>
                    {!detail.builtIn && <button type="button" className="btn btn-secondary" onClick={edit}>Edit</button>}
                    <button type="button" className="btn btn-ghost" onClick={() => downloadTemplate(detail.id, toast)} title="Save as a .json file (to copy to another site or edit)">Download</button>
                    {!detail.builtIn && <button type="button" className="btn btn-ghost stp-danger" onClick={() => setConfirmDelete(true)}>Delete</button>}
                  </div>
                </div>
                {detail.description && <p className="stp-lead">{detail.description}</p>}
                {confirmDelete && (
                  <div className="alert alert-danger stp-confirm-row">
                    Delete the template “{detail.name}”? Services already created from it stay.
                    <span>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>Cancel</button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={doDelete}>Delete</button>
                    </span>
                  </div>
                )}
                <div className="stp-apply-tree-head">
                  <span className="form-label">Kiosk menu</span>
                  <LangTabs lang={lang} setLang={setLang} />
                </div>
                <div className="stp-detail-tree">
                  <TreeView nodes={detail.services} lang={lang} />
                </div>
                {detail.builtIn && <p className="form-help">Built-in templates cannot be changed: use Duplicate to make your own version.</p>}
              </>
            )}
          </div>
        </div>
      )}

      {applying && detail && <ApplyDialog template={detail} onClose={() => setApplying(false)} />}
    </div>
  );
};

export default ServiceTemplates;
