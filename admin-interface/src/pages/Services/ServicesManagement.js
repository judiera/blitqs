import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import api from '../../api';
import {
  AUTO_COLOR, PALETTE, SERVICE_ICONS, ServiceChip, SvgIcon,
  autoIconFor, colorFor, imageUrlFor, isAutoColor,
} from '../../components/ServiceIcons';
import BulkTools from '../../components/BulkTools';
import './ServicesManagement.css';

// CSV import / export (backend: helpers/importServices.js)
const CSV_COLUMNS = [
  { name: 'code', help: 'Empty for a new service. An existing code updates that service. A new code creates the service with it, so other lines can use it as parent.' },
  { name: 'parent_code', help: 'Empty = top level. Otherwise the code of the folder it belongs to (existing service or a line of the file).' },
  { name: 'title_fr', help: 'French title. At least one of the three titles is required.' },
  { name: 'title_mg', help: 'Malagasy title.' },
  { name: 'title_en', help: 'English title.' },
  { name: 'description_fr', help: 'Optional, shown under the title on the kiosk.' },
  { name: 'description_mg', help: 'Optional.' },
  { name: 'description_en', help: 'Optional.' },
  { name: 'sla', help: 'SLA name (or id). Empty = no SLA.' },
  { name: 'picture', help: 'Empty = automatic icon; icon:<name> (e.g. icon:wallet); /gallery/<file>; or an http(s) URL.' },
  { name: 'color', help: 'Tile colour #rrggbb (empty = #4caf50, automatic).' },
  { name: 'display', help: 'list or grid (empty = list).' },
  { name: 'prefix', help: 'Ticket number prefix, 1 to 3 letters (e.g. A). Empty = none. Without this column, updated services keep their prefix.' },
];
const CSV_TEMPLATE = [
  ['100', '', 'Comptes', 'Kaonty', 'Accounts', 'Ouverture et gestion de compte', '', '', '', 'icon:bank', '#0f6cbd', 'list', 'C'],
  ['101', '100', 'Ouverture de compte', 'Fanokafana kaonty', 'Account opening', '', '', '', '', 'icon:document', '', 'list', ''],
  ['102', '100', 'Clôture de compte', 'Fanakatonana kaonty', 'Account closing', '', '', '', '', '', '', 'list', ''],
  ['', '', 'Caisse', 'Vola', 'Cash desk', 'Dépôts et retraits', '', '', '', 'icon:cash', '', 'list', 'A'],
];
const exportServices = async () => {
  const [svcRes, slaRes] = await Promise.all([api.get('/services'), api.get('/slas').catch(() => ({ data: [] }))]);
  const slaName = Object.fromEntries((slaRes.data || []).map(s => [String(s.slaID), s.slaName]));
  const list = svcRes.data || [];
  const children = (parent) => list
    .filter(x => String(x.parent ?? '') === String(parent ?? ''))
    .sort((a, b) => a.serviceCode - b.serviceCode);
  // Folders before their content, so the file reads like the tree
  const ordered = [];
  const visit = (parent, depth) => {
    if (depth > 50) return;
    children(parent).forEach(x => { ordered.push(x); visit(x.serviceCode, depth + 1); });
  };
  visit(null, 0);
  list.forEach(x => { if (!ordered.includes(x)) ordered.push(x); }); // parent missing: still exported
  return ordered.map(x => [
    x.serviceCode, x.parent ?? '', x.title_fr || '', x.title_mg || '', x.title_en || '',
    x.description_fr || '', x.description_mg || '', x.description_en || '',
    x.slaID ? (slaName[String(x.slaID)] || x.slaID) : '', x.picturePath || '', x.pictureColor || '', x.displayType || 'list', x.prefix || '',
  ]);
};

const LANGS = [
  { code: 'FR', label: 'Français' },
  { code: 'MG', label: 'Malagasy' },
  { code: 'EN', label: 'English' },
];

const EMPTY_FORM = {
  titleFR: '', titleMG: '', titleEN: '',
  descriptionFR: '', descriptionMG: '', descriptionEN: '',
  parent: '', slaID: '', picturePath: '', pictureColor: AUTO_COLOR, prefix: '',
};

const titleOf = (s) => s.title_fr || s.title_en || s.title_mg || s.description || `Service #${s.serviceCode}`;

const toForm = (s) => ({
  titleFR: s.title_fr || '', titleMG: s.title_mg || '', titleEN: s.title_en || '',
  descriptionFR: s.description_fr || '', descriptionMG: s.description_mg || '', descriptionEN: s.description_en || '',
  parent: s.parent ?? '', slaID: s.slaID ?? '',
  picturePath: s.picturePath || '', pictureColor: s.pictureColor || AUTO_COLOR,
  prefix: s.prefix || '',
});

const pictureMode = (path) => (!path ? 'auto' : path.startsWith('icon:') ? 'icon' : 'image');

const ServicesManagement = () => {
  const { id } = useParams();
  const { search: query } = useLocation();
  const navigate = useNavigate();
  const apiBase = api.defaults.baseURL;

  const [services, setServices] = useState([]);
  const [slas, setSlas] = useState([]);
  const [gallery, setGallery] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [expanded, setExpanded] = useState(null); // Set of serviceCodes; null = not initialised yet
  const [filter, setFilter] = useState('');

  const [form, setForm] = useState(EMPTY_FORM);
  const [initialForm, setInitialForm] = useState(EMPTY_FORM);
  const [lang, setLang] = useState('FR');
  const [pictureTab, setPictureTab] = useState('auto'); // tab shown; the value is form.picturePath
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState(null); // { ok, text }
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pendingNav, setPendingNav] = useState(null); // URL waiting for "discard changes"
  const [agents, setAgents] = useState([]);
  const [agentBusy, setAgentBusy] = useState(null); // agentID being updated
  const [newAgentId, setNewAgentId] = useState('');
  const [newAgentType, setNewAgentType] = useState('regular');
  const fileInput = useRef(null);

  const isNew = id === 'new';
  const selectedCode = id && !isNew ? Number(id) : null;
  const parentFromQuery = useMemo(() => new URLSearchParams(query).get('parent') || '', [query]);

  // ---------- Data ----------

  const loadAll = useCallback(async () => {
    try {
      const [svcRes, slaRes, galRes, agentRes] = await Promise.all([
        api.get('/services'),
        api.get('/slas').catch(() => ({ data: [] })),
        api.get('/media-api/gallery/list').catch(() => ({ data: [] })),
        api.get('/agents').catch(() => ({ data: [] })),
      ]);
      setAgents(agentRes.data || []);
      setServices(svcRes.data || []);
      setSlas(slaRes.data || []);
      setGallery((galRes.data || []).filter(g => g.type === 'image'));
      setLoadError('');
      return svcRes.data || [];
    } catch (err) {
      setLoadError(err.response?.data?.error || 'Could not load services.');
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const childrenOf = useMemo(() => {
    const map = new Map();
    services.forEach(s => {
      const p = s.parent ?? null;
      if (!map.has(p)) map.set(p, []);
      map.get(p).push(s);
    });
    map.forEach(list => list.sort((a, b) => a.serviceCode - b.serviceCode));
    return map;
  }, [services]);

  const byCode = useMemo(() => new Map(services.map(s => [s.serviceCode, s])), [services]);
  const isFolder = useCallback((code) => (childrenOf.get(code) || []).length > 0, [childrenOf]);

  // How an agent handles a service: 'priority' (taken before regular work), 'regular' or null
  const sameCode = (a, b) => String(a) === String(b);
  const agentTypeFor = useCallback((agent, code) => {
    if ((agent.priorityServiceCodeList || []).some(c => sameCode(c, code))) return 'priority';
    if ((agent.serviceCodeList || []).some(c => sameCode(c, code))) return 'regular';
    return null;
  }, []);
  const agentCountFor = useCallback((code) => agents.filter(a => agentTypeFor(a, code)).length, [agents, agentTypeFor]);

  // Expand every folder the first time data arrives
  useEffect(() => {
    if (expanded === null && services.length) {
      setExpanded(new Set(services.filter(s => isFolder(s.serviceCode)).map(s => s.serviceCode)));
    }
  }, [services, expanded, isFolder]);

  const selected = selectedCode ? byCode.get(selectedCode) : null;

  // Load the selected service (or a blank one) into the form
  useEffect(() => {
    if (loading) return;
    let next = null;
    if (isNew) next = { ...EMPTY_FORM, parent: parentFromQuery ? Number(parentFromQuery) : '' };
    else if (selected) next = toForm(selected);
    if (next) {
      setForm(next);
      setInitialForm(next);
      setPictureTab(pictureMode(next.picturePath));
    }
    setConfirmDelete(false);
    setPendingNav(null);
    setNewAgentId('');
    setNewAgentType('regular');
    setLang('FR');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, parentFromQuery, loading, selected?.serviceCode]);

  const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);
  const hasEditor = isNew || !!selected;

  // ---------- Navigation with unsaved-changes guard ----------

  const go = (url) => {
    if (dirty && hasEditor) setPendingNav(url);
    else navigate(url);
  };

  const discardAndGo = () => {
    const url = pendingNav;
    setForm(initialForm);
    setPictureTab(pictureMode(initialForm.picturePath));
    setPendingNav(null);
    navigate(url);
  };

  // ---------- Tree ----------

  const toggle = (code) => setExpanded(prev => {
    const next = new Set(prev || []);
    next.has(code) ? next.delete(code) : next.add(code);
    return next;
  });

  const filterText = filter.trim().toLowerCase();
  const matchesFilter = useCallback((s) => {
    if (!filterText) return true;
    const own = [s.title_fr, s.title_mg, s.title_en, String(s.serviceCode)].filter(Boolean).join(' ').toLowerCase().includes(filterText);
    return own || (childrenOf.get(s.serviceCode) || []).some(matchesFilter);
  }, [filterText, childrenOf]);

  const renderNode = (s, depth) => {
    if (!matchesFilter(s)) return null;
    const kids = childrenOf.get(s.serviceCode) || [];
    const open = filterText ? true : expanded?.has(s.serviceCode);
    const active = s.serviceCode === selectedCode;
    return (
      <li key={s.serviceCode} role="treeitem" aria-expanded={kids.length ? !!open : undefined} aria-selected={active}>
        <div
          className={`svc-row ${active ? 'active' : ''}`}
          style={{ paddingLeft: 8 + depth * 22 }}
          onClick={() => go(`/services/${s.serviceCode}`)}
        >
          {kids.length ? (
            <button
              type="button"
              className={`svc-twisty ${open ? 'open' : ''}`}
              onClick={(e) => { e.stopPropagation(); toggle(s.serviceCode); }}
              aria-label={open ? 'Collapse' : 'Expand'}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2.5 7.5 6 4 9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          ) : <span className="svc-twisty-spacer" />}
          <ServiceChip service={s} apiBase={apiBase} size={28} isFolder={kids.length > 0} />
          <span className="svc-row-text">
            <span className="svc-row-title">
              {titleOf(s)}
              {s.prefix && <span className="svc-prefix-badge" title="Ticket prefix">{s.prefix}</span>}
            </span>
            {kids.length > 0 && <span className="svc-row-meta">{kids.length} sub-service{kids.length > 1 ? 's' : ''}</span>}
            {kids.length === 0 && agents.length > 0 && agentCountFor(s.serviceCode) === 0 && (
              <span className="svc-row-meta svc-row-warn">No agent assigned</span>
            )}
          </span>
          <button
            type="button"
            className="svc-row-add"
            title="Add a sub-service"
            onClick={(e) => { e.stopPropagation(); go(`/services/new?parent=${s.serviceCode}`); }}
          >
            +
          </button>
        </div>
        {kids.length > 0 && open && <ul role="group">{kids.map(k => renderNode(k, depth + 1))}</ul>}
      </li>
    );
  };

  // ---------- Form helpers ----------

  const set = (key, value) => setForm(prev => ({ ...prev, [key]: value }));
  const mode = pictureTab;

  // Parent options: indented tree, excluding the service itself and its descendants (no cycles)
  const parentOptions = useMemo(() => {
    const excluded = new Set();
    if (selectedCode) {
      const stack = [selectedCode];
      while (stack.length) {
        const c = stack.pop();
        excluded.add(c);
        (childrenOf.get(c) || []).forEach(k => stack.push(k.serviceCode));
      }
    }
    const out = [];
    const walk = (parent, depth) => (childrenOf.get(parent) || []).forEach(s => {
      if (excluded.has(s.serviceCode)) return;
      out.push({ code: s.serviceCode, label: `${'   '.repeat(depth)}${depth ? '└ ' : ''}${titleOf(s)}` });
      walk(s.serviceCode, depth + 1);
    });
    walk(null, 0);
    return out;
  }, [childrenOf, selectedCode]);

  const previewService = { ...form, serviceCode: selectedCode ?? services.length + 1 };
  const previewTitle = form.titleFR || form.titleEN || form.titleMG || 'Service title';
  const previewDesc = form.descriptionFR || form.descriptionEN || form.descriptionMG;
  const folder = selectedCode ? isFolder(selectedCode) : false;
  const sla = slas.find(s => String(s.slaID) === String(form.slaID));
  // A service without a prefix uses the nearest folder's (backend: helpers/numbering.js)
  const inheritedPrefix = (() => {
    const seen = new Set();
    for (let code = form.parent; code !== '' && code != null && !seen.has(String(code));) {
      seen.add(String(code));
      const s = services.find(x => String(x.serviceCode) === String(code));
      if (!s) return '';
      if (s.prefix) return s.prefix;
      code = s.parent ?? '';
    }
    return '';
  })();

  // ---------- Actions ----------

  const flash = (ok, text) => setMessage({ ok, text });

  const save = async () => {
    if (![form.titleFR, form.titleMG, form.titleEN].some(t => t.trim())) {
      setLang('FR');
      flash(false, 'Enter a title in at least one language.');
      return;
    }
    setSaving(true);
    setMessage(null);
    const payload = {
      titleFR: form.titleFR.trim() || null,
      titleMG: form.titleMG.trim() || null,
      titleEN: form.titleEN.trim() || null,
      descriptionFR: form.descriptionFR.trim() || null,
      descriptionMG: form.descriptionMG.trim() || null,
      descriptionEN: form.descriptionEN.trim() || null,
      parent: form.parent === '' ? null : Number(form.parent),
      slaID: form.slaID === '' ? null : Number(form.slaID),
      picturePath: form.picturePath || '',
      pictureColor: form.pictureColor || AUTO_COLOR,
      prefix: form.prefix || null,
    };
    try {
      const res = isNew ? await api.post('/services', payload) : await api.put(`/services/${selectedCode}`, payload);
      const saved = res.data;
      await loadAll();
      setInitialForm(form);
      if (saved?.parent) setExpanded(prev => new Set([...(prev || []), saved.parent]));
      flash(true, isNew ? 'Service created.' : 'Changes saved.');
      if (isNew && saved?.serviceCode) navigate(`/services/${saved.serviceCode}`, { replace: true });
    } catch (err) {
      flash(false, err.response?.data?.error || 'Could not save the service.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setSaving(true);
    try {
      await api.delete(`/services/${selectedCode}`);
      setConfirmDelete(false);
      await loadAll();
      navigate('/services', { replace: true });
      flash(true, 'Service deleted.');
    } catch (err) {
      flash(false, err.response?.data?.error || 'Could not delete the service.');
    } finally {
      setSaving(false);
    }
  };

  // Assign / change / remove an agent for the selected service (applied immediately)
  const setAgentType = async (agentID, type) => {
    const code = selectedCode;
    setAgentBusy(agentID);
    setMessage(null);
    try {
      // Re-read the agent so a parallel edit of its lists is not overwritten
      const { data: fresh } = await api.get(`/agents/${agentID}`);
      const regular = (fresh.serviceCodeList || []).filter(c => !sameCode(c, code));
      const priority = (fresh.priorityServiceCodeList || []).filter(c => !sameCode(c, code));
      if (type === 'regular') regular.push(code);
      if (type === 'priority') priority.push(code);
      await api.put(`/agents/${agentID}/updateServiceList`, { serviceCodeList: regular, priorityServiceCodeList: priority });
      const { data: list } = await api.get('/agents');
      setAgents(list || []);
      const name = fresh.agentName || `Agent #${agentID}`;
      flash(true, type === null ? `${name} no longer calls this service.`
        : `${name} now calls this service as ${type === 'priority' ? 'priority' : 'regular'}.`);
      return true;
    } catch (err) {
      flash(false, err.response?.data?.error || 'Could not update the agent.');
      return false;
    } finally {
      setAgentBusy(null);
    }
  };

  const addAgent = async () => {
    if (!newAgentId) return;
    if (await setAgentType(Number(newAgentId), newAgentType)) setNewAgentId('');
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const data = new FormData();
      data.append('file', file);
      const res = await api.post('/media-api/gallery/upload', data);
      if (res.data?.url) {
        setGallery(prev => [res.data, ...prev.filter(g => g.url !== res.data.url)]);
        set('picturePath', res.data.url);
      }
    } catch (err) {
      flash(false, err.response?.data?.error || 'Upload failed. Use a PNG, JPG, GIF, WebP or SVG image under 50 MB.');
    } finally {
      setUploading(false);
    }
  };

  // ---------- Render ----------

  const roots = childrenOf.get(null) || [];

  return (
    <div className="page svc-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Services</h1>
          <p className="page-subtitle">What customers can choose on the kiosk, and how it looks</p>
        </div>
        <div className="page-actions">
          <BulkTools
            noun="services"
            item="Service"
            endpoint="/services/import"
            filePrefix="services"
            columns={CSV_COLUMNS}
            templateRows={CSV_TEMPLATE}
            exportRows={exportServices}
            notes={[
              'Services missing from the file are not changed or deleted.',
              'Agents are linked to services on the Agents page or in its import (services column).',
            ]}
            onImported={loadAll}
          />
          <button type="button" className="btn btn-secondary" onClick={() => go('/service-templates')} title="Ready-made service lists per type of company">Templates…</button>
          <button className="btn btn-primary" onClick={() => go('/services/new')}>+ New service</button>
        </div>
      </div>

      {loadError && <div className="alert alert-danger">{loadError}</div>}

      <div className="svc-layout">
        {/* ---------- Tree ---------- */}
        <aside className="svc-tree card">
          <div className="svc-tree-tools">
            <input
              type="search"
              placeholder="Search services…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Search services"
            />
            <div className="svc-tree-buttons">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExpanded(new Set(services.map(s => s.serviceCode)))}>Expand all</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExpanded(new Set())}>Collapse all</button>
            </div>
          </div>
          {loading ? (
            <div className="svc-empty">Loading…</div>
          ) : roots.length === 0 ? (
            <div className="svc-empty">No services yet.<br />Use “New service” to create the first one.</div>
          ) : (
            <ul className="svc-tree-list" role="tree" aria-label="Services">
              {roots.map(s => renderNode(s, 0))}
            </ul>
          )}
          {!loading && filterText && !roots.some(matchesFilter) && <div className="svc-empty">No match for “{filter}”.</div>}
        </aside>

        {/* ---------- Editor ---------- */}
        <section className="svc-editor">
          {!hasEditor ? (
            <div className="card svc-placeholder">
              <SvgIcon name="grid" size={40} strokeWidth={1.4} />
              <h2>Select a service</h2>
              <p>Choose a service on the left to edit it, or create a new one.</p>
              {message && <div className={`alert ${message.ok ? 'alert-success' : 'alert-danger'}`}>{message.text}</div>}
            </div>
          ) : (
            <div className="card svc-form">
              {pendingNav && (
                <div className="svc-banner">
                  <span>You have unsaved changes.</span>
                  <button type="button" className="btn btn-sm" onClick={() => setPendingNav(null)}>Keep editing</button>
                  <button type="button" className="btn btn-sm btn-danger" onClick={discardAndGo}>Discard</button>
                </div>
              )}

              {/* Header with live kiosk preview */}
              <header className="svc-form-head">
                <div className="svc-kiosk-preview" title="Preview of the kiosk tile">
                  <ServiceChip service={previewService} apiBase={apiBase} size={64} isFolder={folder} />
                  <div className="svc-kiosk-text">
                    <div className="svc-kiosk-title">{previewTitle}</div>
                    {previewDesc && <div className="svc-kiosk-desc">{previewDesc}</div>}
                  </div>
                  <span className="svc-kiosk-go" style={{ color: colorFor(previewService) }}>›</span>
                </div>
                <div className="svc-form-headline">
                  <h2>{isNew ? 'New service' : titleOf(selected)}</h2>
                  <p>
                    {isNew ? 'Not saved yet' : `#${selectedCode}`}
                    {form.parent !== '' && byCode.get(Number(form.parent)) && <> · in {titleOf(byCode.get(Number(form.parent)))}</>}
                    {folder && <> · folder with {(childrenOf.get(selectedCode) || []).length} sub-service(s)</>}
                  </p>
                </div>
                {!isNew && (
                  <div className="svc-form-actions">
                    <button type="button" className="btn btn-sm" onClick={() => go(`/services/new?parent=${selectedCode}`)}>+ Sub-service</button>
                    {!confirmDelete ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={folder}
                        title={folder ? 'Delete or move its sub-services first' : 'Delete this service'}
                        onClick={() => setConfirmDelete(true)}
                      >
                        Delete
                      </button>
                    ) : (
                      <>
                        <button type="button" className="btn btn-sm btn-danger" disabled={saving} onClick={remove}>Confirm delete</button>
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmDelete(false)}>Cancel</button>
                      </>
                    )}
                  </div>
                )}
              </header>

              {/* Appearance */}
              <section className="svc-section">
                <h3>Picture on the kiosk</h3>
                <div className="svc-segmented" role="radiogroup" aria-label="Picture type">
                  {[['auto', 'Automatic'], ['icon', 'Icon'], ['image', 'Image']].map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={mode === m}
                      className={mode === m ? 'active' : ''}
                      onClick={() => {
                        setPictureTab(m);
                        if (m === 'auto') set('picturePath', '');
                        // Start the icon picker on the icon the kiosk would pick anyway
                        if (m === 'icon' && pictureMode(form.picturePath) !== 'icon') set('picturePath', `icon:${autoIconFor(form, folder)}`);
                        // Image: the value changes only when an image is picked or uploaded
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {mode === 'auto' && (
                  <p className="svc-hint">
                    The kiosk picks an icon from the title:{' '}
                    <strong>{SERVICE_ICONS.find(i => i.name === autoIconFor(form, folder))?.label}</strong>.
                    Choose “Icon” or “Image” to set it yourself.
                  </p>
                )}

                {mode === 'icon' && (
                  <div className="svc-icon-grid">
                    {SERVICE_ICONS.map(icon => {
                      const chosen = form.picturePath === `icon:${icon.name}`;
                      return (
                        <button
                          key={icon.name}
                          type="button"
                          className={`svc-icon-option ${chosen ? 'active' : ''}`}
                          onClick={() => set('picturePath', `icon:${icon.name}`)}
                          aria-pressed={chosen}
                          title={icon.label}
                        >
                          <span style={{ color: colorFor(previewService) }}><SvgIcon name={icon.name} size={26} /></span>
                          <small>{icon.label}</small>
                        </button>
                      );
                    })}
                  </div>
                )}

                {mode === 'image' && (
                  <div className="svc-image-grid">
                    <button type="button" className="svc-upload" disabled={uploading} onClick={() => fileInput.current?.click()}>
                      <span>{uploading ? '…' : '+'}</span>
                      <small>{uploading ? 'Uploading' : 'Upload image'}</small>
                    </button>
                    {gallery.map(img => {
                      const chosen = form.picturePath === img.url;
                      return (
                        <button
                          key={img.url}
                          type="button"
                          className={`svc-image-option ${chosen ? 'active' : ''}`}
                          onClick={() => set('picturePath', img.url)}
                          aria-pressed={chosen}
                          title={img.filename}
                        >
                          <img src={imageUrlFor(img.url, apiBase)} alt={img.filename} loading="lazy" />
                        </button>
                      );
                    })}
                    <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" hidden onChange={upload} />
                  </div>
                )}
                {mode === 'image' && gallery.length === 0 && !uploading && (
                  <p className="svc-hint">No images yet. Upload a square PNG or SVG for the best result.</p>
                )}

                <h3>Color</h3>
                <div className="svc-swatches" role="radiogroup" aria-label="Tile color">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isAutoColor(form.pictureColor)}
                    className={`svc-swatch svc-swatch-auto ${isAutoColor(form.pictureColor) ? 'active' : ''}`}
                    onClick={() => set('pictureColor', AUTO_COLOR)}
                    title="Automatic"
                  >
                    Auto
                  </button>
                  {PALETTE.map(c => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={form.pictureColor.toLowerCase() === c}
                      className={`svc-swatch ${form.pictureColor.toLowerCase() === c ? 'active' : ''}`}
                      style={{ background: c }}
                      onClick={() => set('pictureColor', c)}
                      title={c}
                    />
                  ))}
                  <label className="svc-swatch svc-swatch-custom" title="Custom color">
                    <input
                      type="color"
                      value={isAutoColor(form.pictureColor) ? colorFor(previewService) : form.pictureColor.slice(0, 7)}
                      onChange={(e) => set('pictureColor', e.target.value)}
                    />
                  </label>
                </div>
              </section>

              {/* Texts */}
              <section className="svc-section">
                <h3>Text shown to customers</h3>
                <div className="svc-tabs" role="tablist">
                  {LANGS.map(l => {
                    const filled = form[`title${l.code}`].trim();
                    return (
                      <button
                        key={l.code}
                        type="button"
                        role="tab"
                        aria-selected={lang === l.code}
                        className={lang === l.code ? 'active' : ''}
                        onClick={() => setLang(l.code)}
                      >
                        {l.label}
                        <span className={`svc-dot ${filled ? 'on' : ''}`} aria-label={filled ? 'filled' : 'empty'} />
                      </button>
                    );
                  })}
                </div>
                <label className="svc-field">
                  <span>Title</span>
                  <input type="text" maxLength={120} value={form[`title${lang}`]} onChange={(e) => set(`title${lang}`, e.target.value)}
                    placeholder={lang === 'FR' ? 'e.g. Retrait d’argent' : lang === 'MG' ? 'oh: Fakana vola' : 'e.g. Cash withdrawal'} />
                </label>
                <label className="svc-field">
                  <span>Description <em>(optional)</em></span>
                  <textarea rows={2} maxLength={300} value={form[`description${lang}`]} onChange={(e) => set(`description${lang}`, e.target.value)}
                    placeholder="One short sentence shown under the title" />
                </label>
                <p className="svc-hint">A title is needed in at least one language. Missing languages fall back to French, then English.</p>
              </section>

              {/* Organisation */}
              <section className="svc-section svc-section-grid">
                <label className="svc-field">
                  <span>Inside</span>
                  <select value={form.parent} onChange={(e) => set('parent', e.target.value === '' ? '' : Number(e.target.value))}>
                    <option value="">Home screen (top level)</option>
                    {parentOptions.map(o => <option key={o.code} value={o.code}>{o.label}</option>)}
                  </select>
                </label>
                <label className="svc-field">
                  <span>Service level (SLA)</span>
                  <select value={form.slaID} onChange={(e) => set('slaID', e.target.value === '' ? '' : Number(e.target.value))}>
                    <option value="">None (no SLA)</option>
                    {slas.map(s => <option key={s.slaID} value={s.slaID}>{s.slaName}</option>)}
                  </select>
                  <small className="svc-hint">
                    {sla
                      ? `Wait ≤ ${sla.maxWaitingTime} min · handling ≤ ${sla.maxResolvingTimeRegular} min (priority ${sla.maxResolvingTimePriority} min)`
                      : 'No time limit and no breach alert for its tickets.'}
                    {' '}<Link to="/slas">Edit SLAs</Link>
                  </small>
                </label>
                <label className="svc-field">
                  <span>Ticket prefix <em>(optional)</em></span>
                  <input
                    type="text"
                    className="svc-prefix-input"
                    maxLength={3}
                    value={form.prefix}
                    onChange={(e) => set('prefix', e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
                    placeholder={inheritedPrefix || 'none'}
                    aria-describedby="svc-prefix-hint"
                  />
                  <small className="svc-hint" id="svc-prefix-hint">
                    {form.prefix
                      ? `Tickets read ${form.prefix}12, ${form.prefix}13…`
                      : inheritedPrefix
                        ? `Empty: uses ${inheritedPrefix}, the prefix of the folder it is in.`
                        : '1 to 3 letters. Empty: no prefix.'}
                    {' '}Used when the numbering has prefixes (<Link to="/tokens">Numbering</Link>).
                  </small>
                </label>
              </section>

              {/* Agents */}
              <section className="svc-section">
                <h3>Agents who can call this ticket</h3>
                {isNew ? (
                  <p className="svc-hint">Create the service first, then assign agents here.</p>
                ) : folder ? (
                  <p className="svc-hint">This is a folder: customers choose one of its sub-services, so tickets are never created for it. Assign agents to the sub-services instead.</p>
                ) : (
                  <>
                    {(() => {
                      const assigned = agents
                        .map(a => ({ agent: a, type: agentTypeFor(a, selectedCode) }))
                        .filter(x => x.type)
                        .sort((x, y) => (x.type === y.type ? x.agent.agentName.localeCompare(y.agent.agentName) : x.type === 'priority' ? -1 : 1));
                      const available = agents.filter(a => !agentTypeFor(a, selectedCode));
                      return (
                        <>
                          {assigned.length === 0 ? (
                            <div className="alert alert-warning svc-agent-warning">
                              No agent can call tickets for this service. Customers who choose it would wait indefinitely.
                            </div>
                          ) : (
                            <ul className="svc-agents">
                              {assigned.map(({ agent, type }) => (
                                <li key={agent.agentID} className={agentBusy === agent.agentID ? 'busy' : ''}>
                                  <span className="svc-agent-avatar" aria-hidden="true">{agent.agentName.slice(0, 2).toUpperCase()}</span>
                                  <span className="svc-agent-text">
                                    <span className="svc-agent-name">
                                      {agent.agentName}
                                      {agent.role === 'admin' && <span className="badge badge-gray">admin</span>}
                                    </span>
                                    <span className="svc-agent-meta">
                                      {agent.agentCounter && agent.agentCounter !== 'none' ? agent.agentCounter : 'No counter assigned'}
                                    </span>
                                  </span>
                                  <span className="svc-segmented svc-segmented-sm" role="radiogroup" aria-label={`Priority for ${agent.agentName}`}>
                                    {[['regular', 'Regular'], ['priority', 'Priority']].map(([value, label]) => (
                                      <button
                                        key={value}
                                        type="button"
                                        role="radio"
                                        aria-checked={type === value}
                                        className={type === value ? 'active' : ''}
                                        disabled={agentBusy !== null}
                                        onClick={() => type !== value && setAgentType(agent.agentID, value)}
                                      >
                                        {label}
                                      </button>
                                    ))}
                                  </span>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-ghost"
                                    disabled={agentBusy !== null}
                                    onClick={() => setAgentType(agent.agentID, null)}
                                  >
                                    Remove
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}

                          {available.length > 0 ? (
                            <div className="svc-agent-add">
                              <select value={newAgentId} onChange={(e) => setNewAgentId(e.target.value)} aria-label="Agent to add">
                                <option value="">Add an agent…</option>
                                {available.map(a => (
                                  <option key={a.agentID} value={a.agentID}>
                                    {a.agentName}{a.agentCounter && a.agentCounter !== 'none' ? ` (${a.agentCounter})` : ''}
                                  </option>
                                ))}
                              </select>
                              <select value={newAgentType} onChange={(e) => setNewAgentType(e.target.value)} aria-label="Priority">
                                <option value="regular">Regular</option>
                                <option value="priority">Priority</option>
                              </select>
                              <button type="button" className="btn" disabled={!newAgentId || agentBusy !== null} onClick={addAgent}>
                                Add agent
                              </button>
                            </div>
                          ) : (
                            <p className="svc-hint">Every agent already calls this service.</p>
                          )}
                          <p className="svc-hint">
                            <strong>Priority</strong>: the agent calls these tickets before their regular ones.
                            Changes apply immediately.
                          </p>
                        </>
                      );
                    })()}
                  </>
                )}
              </section>

              <footer className="svc-form-foot">
                {message && <span className={`svc-status ${message.ok ? 'ok' : 'error'}`} role="status">{message.text}</span>}
                <span className="svc-spacer" />
                <button type="button" className="btn" disabled={!dirty || saving} onClick={() => { setForm(initialForm); setPictureTab(pictureMode(initialForm.picturePath)); setMessage(null); }}>
                  Undo changes
                </button>
                <button type="button" className="btn btn-primary" disabled={saving || (!dirty && !isNew)} onClick={save}>
                  {saving ? 'Saving…' : isNew ? 'Create service' : 'Save'}
                </button>
              </footer>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default ServicesManagement;
