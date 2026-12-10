import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api';
import { useToast } from '../../components/ToastNotification';
import BulkTools from '../../components/BulkTools';
import '../Counters/CountersManagement.css'; // shared switch (ctr-switch)
import './WrapUpCodesManagement.css';

const errorText = (err, fallback) => err?.response?.data?.error || err?.response?.data?.message || fallback;

// Empty levels are stored as 'NA' by the backend (routes/wrapUpCodes.js)
const shown = (v) => (v && v !== 'NA' ? v : '');
const codeLabel = (c) => [c.N1, c.N2, c.N3].map(shown).filter(Boolean).join(' › ');
const EMPTY_FORM = { N1: '', N2: '', N3: '' };
const LEVELS = [
  { key: 'N1', label: 'Category', placeholder: 'e.g. Account', required: true },
  { key: 'N2', label: 'Subcategory', placeholder: 'e.g. Opening (optional)' },
  { key: 'N3', label: 'Detail', placeholder: 'e.g. Completed (optional)' },
];
// CSV import / export (backend: routes/wrapUpCodes.js planImport)
const CSV_COLUMNS = [
  { name: 'id', help: 'Empty for a new code. The id of an existing code updates it (see Export).' },
  { name: 'category', help: 'Required.' },
  { name: 'subcategory', help: 'Optional.' },
  { name: 'detail', help: 'Optional; needs a subcategory.' },
  { name: 'active', help: 'yes or no (empty = yes). Disabled codes are hidden from agents.' },
];
const CSV_TEMPLATE = [
  ['', 'Account', 'Opening', 'Completed', 'yes'],
  ['', 'Account', 'Opening', 'Documents missing', 'yes'],
  ['', 'Information', 'Prices', '', 'yes'],
  ['', 'Complaint', '', '', 'yes'],
];
const exportCodes = async () => {
  const res = await api.get('/wrapUpCodes');
  return (res.data || [])
    .sort((a, b) => codeLabel(a).localeCompare(codeLabel(b), undefined, { sensitivity: 'base', numeric: true }))
    .map(c => [c.id, shown(c.N1), shown(c.N2), shown(c.N3), c.isActive !== false ? 'yes' : 'no']);
};

const formError = (f) => {
  if (!f.N1.trim()) return 'The category is required';
  if (!f.N2.trim() && f.N3.trim()) return 'A detail needs a subcategory';
  return null;
};

/**
 * Wrap-up codes: what was done for the customer, picked by agents when they close a ticket.
 * Codes already used on tickets can only be disabled, so ticket history keeps its labels.
 */
const WrapUpCodesManagement = () => {
  const toast = useToast();
  const [codes, setCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showDisabled, setShowDisabled] = useState(true);
  const [form, setForm] = useState(EMPTY_FORM);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null); // { id, N1, N2, N3 } with '' for empty levels
  const [busyId, setBusyId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/wrapUpCodes', { params: { withUsage: 1 } });
      setCodes(res.data || []);
    } catch (err) {
      toast.error(errorText(err, 'Could not load the wrap-up codes'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { load(); }, [load]);

  // Sorted by category, subcategory, detail; filtered by the search box
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...codes]
      .filter(c => showDisabled || c.isActive !== false)
      .filter(c => !q || codeLabel(c).toLowerCase().includes(q) || String(c.id) === q)
      .sort((a, b) => codeLabel(a).localeCompare(codeLabel(b), undefined, { sensitivity: 'base', numeric: true }));
  }, [codes, search, showDisabled]);

  // Suggestions for the levels already in use (consistent spelling)
  const suggestions = useMemo(() => ({
    N1: [...new Set(codes.map(c => shown(c.N1)).filter(Boolean))].sort(),
    N2: [...new Set(codes.filter(c => !form.N1.trim() || c.N1.toLowerCase() === form.N1.trim().toLowerCase()).map(c => shown(c.N2)).filter(Boolean))].sort(),
  }), [codes, form.N1]);

  const stats = useMemo(() => ({
    total: codes.length,
    active: codes.filter(c => c.isActive !== false).length,
    categories: new Set(codes.map(c => c.N1.toLowerCase())).size,
  }), [codes]);

  const create = async (e) => {
    e.preventDefault();
    if (formError(form)) return;
    setCreating(true);
    try {
      await api.post('/wrapUpCodes', form);
      toast.success(`Code "${codeLabel(form)}" created`);
      // Keep the category: codes are usually added several per category
      setForm({ ...EMPTY_FORM, N1: form.N1 });
      await load();
    } catch (err) {
      toast.error(errorText(err, 'Could not create the code'));
    } finally {
      setCreating(false);
    }
  };

  const update = async (id, changes, successText) => {
    setBusyId(id);
    try {
      await api.put(`/wrapUpCodes/${id}`, changes);
      if (successText) toast.success(successText);
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(errorText(err, 'Could not save the code'));
    } finally {
      setBusyId(null);
    }
  };

  const saveEdit = () => {
    if (!editing || formError(editing)) return;
    const original = codes.find(c => c.id === editing.id);
    const changes = {};
    LEVELS.forEach(({ key }) => { if (editing[key].trim() !== shown(original[key])) changes[key] = editing[key]; });
    if (!Object.keys(changes).length) { setEditing(null); return; }
    update(editing.id, changes, 'Code saved');
  };

  const remove = async (code) => {
    setBusyId(code.id);
    try {
      await api.delete(`/wrapUpCodes/${code.id}`);
      toast.success(`Code "${codeLabel(code)}" deleted`);
      setConfirmDelete(null);
      await load();
    } catch (err) {
      toast.error(errorText(err, 'Could not delete the code'));
    } finally {
      setBusyId(null);
    }
  };

  const editKey = (e) => {
    if (e.key === 'Enter') saveEdit();
    if (e.key === 'Escape') setEditing(null);
  };

  const createError = form.N1 || form.N2 || form.N3 ? formError(form) : null;

  return (
    <div className="page wuc-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Wrap-up Codes</h1>
          <p className="page-subtitle">
            What was done for the customer. Agents tick one or more codes when they close a ticket (Agent Caller).
            Up to three levels: category › subcategory › detail.
          </p>
        </div>
        <div className="page-actions">
          <BulkTools
            noun="wrap-up codes"
            item="Code"
            endpoint="/wrapUpCodes/import"
            filePrefix="wrap-up-codes"
            columns={CSV_COLUMNS}
            templateRows={CSV_TEMPLATE}
            exportRows={exportCodes}
            notes={['Without an id, a line with the same three levels as an existing code updates it (only "active" can change).']}
            onImported={load}
          />
        </div>
      </div>

      <form className="card wuc-create" onSubmit={create}>
        {LEVELS.map(l => (
          <div key={l.key} className="wuc-create-field">
            <label className="form-label" htmlFor={`wuc-new-${l.key}`}>
              {l.label}{l.required ? '' : <span className="wuc-muted"> (optional)</span>}
            </label>
            <input
              id={`wuc-new-${l.key}`}
              className="form-input"
              placeholder={l.placeholder}
              maxLength={100}
              list={suggestions[l.key] ? `wuc-list-${l.key}` : undefined}
              value={form[l.key]}
              onChange={(e) => setForm({ ...form, [l.key]: e.target.value })}
            />
            {suggestions[l.key] && (
              <datalist id={`wuc-list-${l.key}`}>
                {suggestions[l.key].map(v => <option key={v} value={v} />)}
              </datalist>
            )}
          </div>
        ))}
        <button type="submit" className="btn btn-primary" disabled={creating || !!formError(form)}>
          {creating ? 'Adding…' : '+ Add code'}
        </button>
        {createError && <div className="wuc-form-error">{createError}</div>}
      </form>

      <div className="card">
        <div className="wuc-toolbar">
          <input
            type="search"
            className="form-input wuc-search"
            placeholder="Search codes"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label className="wuc-check">
            <input type="checkbox" checked={showDisabled} onChange={(e) => setShowDisabled(e.target.checked)} />
            Show disabled codes
          </label>
          <div className="wuc-stats">
            <span><strong>{stats.total}</strong> codes</span>
            <span><strong>{stats.active}</strong> active</span>
            <span><strong>{stats.categories}</strong> categories</span>
          </div>
        </div>

        {loading ? (
          <div className="wuc-empty">Loading…</div>
        ) : !codes.length ? (
          <div className="wuc-empty">
            <strong>No wrap-up code yet</strong>
            <p>Add the outcomes agents choose from when closing a ticket.</p>
          </div>
        ) : (
          <div className="table-container wuc-table-wrap">
            <table className="table wuc-table">
              <thead>
                <tr>
                  <th className="wuc-id">#</th>
                  {LEVELS.map(l => <th key={l.key}>{l.label}</th>)}
                  <th title="Number of tickets that have this code">Used on</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {visible.map(c => {
                  const isEditing = editing?.id === c.id;
                  const busy = busyId === c.id;
                  const active = c.isActive !== false;
                  const used = c.usedCount || 0;
                  return (
                    <tr key={c.id} className={active ? '' : 'is-inactive'}>
                      <td className="wuc-id">{c.id}</td>
                      {LEVELS.map(l => (
                        <td key={l.key}>
                          {isEditing ? (
                            <input
                              className="form-input wuc-inline-input"
                              autoFocus={l.key === 'N1'}
                              maxLength={100}
                              value={editing[l.key]}
                              aria-label={l.label}
                              onChange={(e) => setEditing({ ...editing, [l.key]: e.target.value })}
                              onKeyDown={editKey}
                            />
                          ) : shown(c[l.key])
                            ? <span className={l.key === 'N1' ? 'wuc-category' : ''}>{shown(c[l.key])}</span>
                            : <span className="wuc-muted">—</span>}
                        </td>
                      ))}
                      <td className="wuc-num">{used ? `${used} ticket${used > 1 ? 's' : ''}` : <span className="wuc-muted">Never</span>}</td>
                      <td>
                        <label className="ctr-switch" title={active ? 'Disable: agents will no longer see it' : 'Enable'}>
                          <input
                            type="checkbox"
                            checked={active}
                            disabled={busy}
                            onChange={(e) => update(c.id, { isActive: e.target.checked }, e.target.checked ? `"${codeLabel(c)}" enabled` : `"${codeLabel(c)}" disabled`)}
                          />
                          <span className="ctr-switch-track" />
                          <span className="ctr-switch-label">{active ? 'Active' : 'Disabled'}</span>
                        </label>
                      </td>
                      <td className="wuc-actions">
                        {isEditing ? (
                          <>
                            <button type="button" className="btn btn-sm btn-primary" disabled={busy || !!formError(editing)} onClick={saveEdit}>Save</button>
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
                          </>
                        ) : confirmDelete === c.id ? (
                          <>
                            <span className="wuc-confirm-text">Delete?</span>
                            <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => remove(c)}>Delete</button>
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmDelete(null)}>Cancel</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn btn-sm" onClick={() => setEditing({ id: c.id, N1: shown(c.N1), N2: shown(c.N2), N3: shown(c.N3) })}>Edit</button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost wuc-delete"
                              disabled={used > 0}
                              title={used ? 'Already used on tickets: disable it instead' : 'Delete this code'}
                              onClick={() => setConfirmDelete(c.id)}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!visible.length && (
                  <tr><td colSpan={7} className="wuc-muted wuc-nomatch">No code matches “{search}”.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {codes.some(c => c.usedCount > 0) && (
        <p className="wuc-note">
          Renaming a code that is already used also changes it on past tickets. To change its meaning, disable it and add a new one.
        </p>
      )}
    </div>
  );
};

export default WrapUpCodesManagement;
