import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { useToast } from '../../components/ToastNotification';
import { statusLabel, statusBadge } from '../Tickets/ticketStatus';
import '../Counters/CountersManagement.css'; // shared switch (ctr-switch)
import './TokensManagement.css';
import { ProBadge } from '../../modules';

const errorText = (err, fallback) => err?.response?.data?.error || err?.response?.data?.message || fallback;
const serviceName = (s) => s.title_fr || s.title_mg || s.title_en || s.description || `Service ${s.serviceCode}`;
const timeOf = (date) => new Date(date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const isWhole = (v) => /^\d+$/.test(String(v).trim()) && Number(v) >= 1 && Number(v) <= 999999;
const REFRESH_MS = 15000;

// The four numbering choices (backend: helpers/numbering.js). Numbers restart at midnight.
const MODES = [
  {
    id: 'token',
    title: 'Pre-printed tokens',
    text: 'Nothing is printed. The reception agent hands out a token and types its number on the kiosk.',
    example: '7, 15, 3…',
  },
  {
    id: 'plain',
    title: 'Printed tickets, no prefix',
    text: 'The kiosk prints a ticket. One sequence for all services.',
    example: '1, 2, 3, 4…',
  },
  {
    id: 'global',
    title: 'Printed tickets, one sequence with prefix',
    text: 'One sequence for all services; each ticket shows its service prefix.',
    example: 'A1, B2, A3, C4…',
  },
  {
    id: 'perPrefix',
    title: 'Printed tickets, one sequence per prefix',
    text: 'Each prefix counts on its own. Services without a prefix share one sequence.',
    example: 'A1, B1, A2, C1…',
  },
];
const PREFIXED = ['global', 'perPrefix'];

const STATES = {
  free: { label: 'Free', badge: 'badge-success' },
  inUse: { label: 'In use', badge: 'badge-warning' },
  inactive: { label: 'Disabled', badge: 'badge-gray' },
};
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'free', label: 'Free' },
  { id: 'inUse', label: 'In use' },
  { id: 'inactive', label: 'Disabled' },
];

/**
 * Token mode: pre-printed tokens replace printed tickets (backend: routes/tokens.js).
 * The mode (site preference queueMode) is set here, normally at the start of the day.
 * A token is "in use" while one of today's tickets holding it is open; it is free again
 * once that ticket is closed or cancelled.
 */
const TokensManagement = () => {
  const toast = useToast();
  // The toast context value is recreated on every render: keep it out of effect deps.
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const [tokens, setTokens] = useState([]);
  const [services, setServices] = useState({});
  const [mode, setMode] = useState(null); // 'token' | 'plain' | 'global' | 'perPrefix'
  const [allowed, setAllowed] = useState(['token', 'plain', 'global', 'perPrefix']); // Community: plain only
  const [prefixCount, setPrefixCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pendingMode, setPendingMode] = useState(null);
  const [modeSaving, setModeSaving] = useState(false);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const [single, setSingle] = useState({ number: '', note: '' });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null); // { id, number, note }
  const [busyId, setBusyId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const loadTokens = useCallback(async (silent = false) => {
    try {
      const res = await api.get('/tokens');
      setTokens(res.data || []);
    } catch (err) {
      if (!silent) toastRef.current.error(errorText(err, 'Could not load the tokens'));
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [modeRes, servicesRes] = await Promise.all([api.get('/tokens/mode'), api.get('/services')]);
        setMode(modeRes.data?.choice || (modeRes.data?.mode === 'token' ? 'token' : 'plain'));
        if (Array.isArray(modeRes.data?.allowed)) setAllowed(modeRes.data.allowed);
        setServices(Object.fromEntries((servicesRes.data || []).map(s => [String(s.serviceCode), serviceName(s)])));
        setPrefixCount((servicesRes.data || []).filter(s => s.prefix).length);
      } catch (err) {
        toastRef.current.error(errorText(err, 'Could not load the queue mode'));
      }
      await loadTokens();
      setLoading(false);
    })();
  }, [loadTokens]);

  // States change as tickets are closed: refresh quietly while the page is open
  useEffect(() => {
    const timer = setInterval(() => loadTokens(true), REFRESH_MS);
    return () => clearInterval(timer);
  }, [loadTokens]);

  const stats = useMemo(() => ({
    total: tokens.length,
    free: tokens.filter(t => t.state === 'free').length,
    inUse: tokens.filter(t => t.state === 'inUse').length,
    inactive: tokens.filter(t => t.state === 'inactive').length,
  }), [tokens]);

  const maxNumber = useMemo(() => tokens.reduce((m, t) => Math.max(m, t.number), 0), [tokens]);

  // Range suggestion: 1–100 for a new site, otherwise the next ten numbers
  useEffect(() => {
    if (loading) return;
    setRange(r => (r.from || r.to ? r : maxNumber ? { from: String(maxNumber + 1), to: String(maxNumber + 10) } : { from: '1', to: '100' }));
  }, [loading, maxNumber]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tokens
      .filter(t => filter === 'all' || t.state === filter)
      .filter(t => !q || String(t.number) === q.replace(/^0+(?=\d)/, '') || (t.note || '').toLowerCase().includes(q));
  }, [tokens, filter, search]);

  const switchMode = async () => {
    setModeSaving(true);
    try {
      const res = await api.put('/tokens/numbering', { choice: pendingMode });
      setMode(res.data?.choice || pendingMode);
      toast.success(pendingMode === 'token'
        ? 'Token mode on: the kiosk asks for the token number'
        : `Printed tickets: ${MODES.find(m => m.id === pendingMode).example}`);
      setPendingMode(null);
    } catch (err) {
      toast.error(errorText(err, 'Could not change the mode'));
    } finally {
      setModeSaving(false);
    }
  };

  const rangeError = (() => {
    if (!range.from && !range.to) return null;
    if (!isWhole(range.from) || !isWhole(range.to)) return 'From and to must be whole numbers from 1 to 999999';
    if (Number(range.from) > Number(range.to)) return 'From must not be greater than to';
    if (Number(range.to) - Number(range.from) + 1 > 5000) return 'At most 5000 tokens at once';
    return null;
  })();
  const singleError = single.number && !isWhole(single.number) ? 'The number must be a whole number from 1 to 999999' : null;

  const generate = async (e) => {
    e.preventDefault();
    if (rangeError || !range.from || !range.to) return;
    setAdding(true);
    try {
      const res = await api.post('/tokens/generate', { from: range.from, to: range.to });
      const { created, skipped } = res.data || {};
      toast.success(created
        ? `${created} token${created > 1 ? 's' : ''} added${skipped ? ` (${skipped} already existed)` : ''}`
        : 'All these tokens already exist');
      setRange({ from: '', to: '' });
      await loadTokens();
    } catch (err) {
      toast.error(errorText(err, 'Could not add the tokens'));
    } finally {
      setAdding(false);
    }
  };

  const addOne = async (e) => {
    e.preventDefault();
    if (!single.number || singleError) return;
    setAdding(true);
    try {
      await api.post('/tokens', single);
      toast.success(`Token ${Number(single.number)} added`);
      setSingle({ number: '', note: '' });
      await loadTokens();
    } catch (err) {
      toast.error(errorText(err, 'Could not add the token'));
    } finally {
      setAdding(false);
    }
  };

  const update = async (id, changes, successText) => {
    setBusyId(id);
    try {
      await api.put(`/tokens/${id}`, changes);
      if (successText) toast.success(successText);
      setEditing(null);
      await loadTokens();
    } catch (err) {
      toast.error(errorText(err, 'Could not save the token'));
    } finally {
      setBusyId(null);
    }
  };

  const saveEdit = () => {
    if (!editing || !isWhole(editing.number)) return;
    const original = tokens.find(t => t.id === editing.id);
    const changes = {};
    if (Number(editing.number) !== original.number) changes.number = editing.number;
    if (editing.note.trim() !== (original.note || '')) changes.note = editing.note;
    if (!Object.keys(changes).length) { setEditing(null); return; }
    update(editing.id, changes, 'Token saved');
  };

  const remove = async (token) => {
    setBusyId(token.id);
    try {
      await api.delete(`/tokens/${token.id}`);
      toast.success(`Token ${token.number} deleted`);
      setConfirmDelete(null);
      await loadTokens();
    } catch (err) {
      toast.error(errorText(err, 'Could not delete the token'));
    } finally {
      setBusyId(null);
    }
  };

  const editKey = (e) => {
    if (e.key === 'Enter') saveEdit();
    if (e.key === 'Escape') setEditing(null);
  };

  const activeCount = stats.free + stats.inUse;

  return (
    <div className="page tok-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Numbering &amp; tokens</h1>
          <p className="page-subtitle">
            How tickets are numbered: printed tickets, with or without the service prefix, or pre-printed
            tokens handed out at the entrance. Customers are always called in order of arrival.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={() => loadTokens()}>Refresh</button>
        </div>
      </div>

      <section className="card tok-mode" aria-labelledby="tok-mode-title">
        <header className="tok-section-head">
          <h2 id="tok-mode-title">Numbering</h2>
          <p>Set it at the start of the day, before the first customer. Prefixes are set per service (<Link to="/services">Services</Link>).</p>
        </header>
        <div className="tok-mode-options" role="radiogroup" aria-labelledby="tok-mode-title">
          {MODES.map(m => {
            const current = mode === m.id;
            const locked = !allowed.includes(m.id); // BlitQS Pro numbering module
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={current}
                className={`tok-mode-option ${current ? 'is-current' : ''} ${pendingMode === m.id ? 'is-pending' : ''} ${locked ? 'is-locked' : ''}`}
                disabled={mode === null || modeSaving || locked}
                title={locked ? 'Part of BlitQS Pro' : undefined}
                onClick={() => setPendingMode(current ? null : m.id)}
              >
                <span className="tok-mode-radio" aria-hidden="true" />
                <span className="tok-mode-text">
                  <strong>{m.title}{locked && <> <ProBadge /></>}</strong>
                  <span>{m.text}</span>
                  <span className="tok-mode-example">{m.example}</span>
                </span>
                {current && <span className="badge badge-primary tok-mode-badge">Active</span>}
              </button>
            );
          })}
        </div>
        {pendingMode && (
          <div className="tok-mode-confirm">
            <span>
              Switch to <strong>{MODES.find(m => m.id === pendingMode).title.toLowerCase()}</strong>?
              {pendingMode === 'token' && !activeCount && ' There is no active token yet: add tokens below first, or the kiosk will refuse every number.'}
              {pendingMode !== 'token' && mode === 'token' && stats.inUse > 0 && ` ${stats.inUse} token${stats.inUse > 1 ? 's are' : ' is'} still in use: those customers keep their place.`}
              {PREFIXED.includes(pendingMode) && !prefixCount && ' No service has a prefix yet: set them in Services, or the numbers will have none.'}
            </span>
            <button type="button" className="btn btn-sm btn-primary" disabled={modeSaving} onClick={switchMode}>
              {modeSaving ? 'Switching…' : 'Switch'}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" disabled={modeSaving} onClick={() => setPendingMode(null)}>Cancel</button>
          </div>
        )}
      </section>

      {/* Token list: only where tokens can be used (BlitQS Pro numbering module) */}
      {allowed.includes('token') && (<>
      <section className="card tok-add" aria-label="Add tokens">
        <form className="tok-add-group" onSubmit={generate}>
          <div className="tok-add-title">Add a series</div>
          <div className="tok-field">
            <label className="form-label" htmlFor="tok-from">From</label>
            <input id="tok-from" className="form-input tok-num-input" inputMode="numeric" value={range.from}
              onChange={(e) => setRange({ ...range, from: e.target.value })} />
          </div>
          <div className="tok-field">
            <label className="form-label" htmlFor="tok-to">To</label>
            <input id="tok-to" className="form-input tok-num-input" inputMode="numeric" value={range.to}
              onChange={(e) => setRange({ ...range, to: e.target.value })} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={adding || !!rangeError || !range.from || !range.to}>
            {adding ? 'Adding…' : 'Add series'}
          </button>
          {rangeError && <div className="tok-form-error">{rangeError}</div>}
          {!rangeError && <div className="tok-hint">Numbers that already exist are skipped.</div>}
        </form>

        <div className="tok-add-divider" role="separator" />

        <form className="tok-add-group" onSubmit={addOne}>
          <div className="tok-add-title">Add one token</div>
          <div className="tok-field">
            <label className="form-label" htmlFor="tok-number">Number</label>
            <input id="tok-number" className="form-input tok-num-input" inputMode="numeric" value={single.number}
              onChange={(e) => setSingle({ ...single, number: e.target.value })} />
          </div>
          <div className="tok-field tok-field-grow">
            <label className="form-label" htmlFor="tok-note">Note <span className="tok-muted">(optional)</span></label>
            <input id="tok-note" className="form-input" maxLength={255} placeholder="e.g. replacement for token 12" value={single.note}
              onChange={(e) => setSingle({ ...single, note: e.target.value })} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={adding || !single.number || !!singleError}>+ Add</button>
          {singleError && <div className="tok-form-error">{singleError}</div>}
        </form>
      </section>

      <div className="card">
        <div className="tok-toolbar">
          <input
            type="search"
            className="form-input tok-search"
            placeholder="Token number or note"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="tok-filters" role="tablist" aria-label="Filter tokens">
            {FILTERS.map(f => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                className={`tok-filter ${filter === f.id ? 'is-active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
                <span className="tok-filter-count">{f.id === 'all' ? stats.total : stats[f.id]}</span>
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="tok-empty">Loading…</div>
        ) : !tokens.length ? (
          <div className="tok-empty">
            <strong>No token yet</strong>
            <p>Add the series of numbers printed on your tokens, for example 1 to 100.</p>
          </div>
        ) : (
          <div className="table-container tok-table-wrap">
            <table className="table tok-table">
              <thead>
                <tr>
                  <th className="tok-col-number">Token</th>
                  <th>State</th>
                  <th>Current ticket</th>
                  <th>Note</th>
                  <th>Active</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {visible.map(t => {
                  const isEditing = editing?.id === t.id;
                  const busy = busyId === t.id;
                  const inUse = !!t.ticket;
                  return (
                    <tr key={t.id} className={t.isActive ? '' : 'is-inactive'}>
                      <td className="tok-col-number">
                        {isEditing ? (
                          <input
                            className="form-input tok-num-input"
                            autoFocus
                            inputMode="numeric"
                            aria-label="Token number"
                            disabled={inUse}
                            title={inUse ? 'In use: the number can change once the ticket is closed' : undefined}
                            value={editing.number}
                            onChange={(e) => setEditing({ ...editing, number: e.target.value })}
                            onKeyDown={editKey}
                          />
                        ) : <span className="tok-number">{t.number}</span>}
                      </td>
                      <td><span className={`badge ${STATES[t.state]?.badge || 'badge-gray'}`}>{STATES[t.state]?.label || t.state}</span></td>
                      <td>
                        {t.ticket ? (
                          <Link to={`/tickets/${t.ticket.id}`} className="tok-ticket">
                            <span>{services[String(t.ticket.serviceID)] || `Service ${t.ticket.serviceID}`}</span>
                            <span className={`badge ${statusBadge(t.ticket.statusID)}`}>{statusLabel(t.ticket.statusID)}</span>
                            <span className="tok-muted">since {timeOf(t.ticket.createdAt)}</span>
                          </Link>
                        ) : <span className="tok-muted">—</span>}
                      </td>
                      <td className="tok-note">
                        {isEditing ? (
                          <input
                            className="form-input"
                            maxLength={255}
                            aria-label="Note"
                            value={editing.note}
                            onChange={(e) => setEditing({ ...editing, note: e.target.value })}
                            onKeyDown={editKey}
                          />
                        ) : t.note || <span className="tok-muted">—</span>}
                      </td>
                      <td>
                        <label className="ctr-switch" title={t.isActive ? 'Disable (lost or damaged): the kiosk will refuse it' : 'Enable'}>
                          <input
                            type="checkbox"
                            checked={!!t.isActive}
                            disabled={busy}
                            onChange={(e) => update(t.id, { isActive: e.target.checked }, `Token ${t.number} ${e.target.checked ? 'enabled' : 'disabled'}`)}
                          />
                          <span className="ctr-switch-track" />
                          <span className="ctr-switch-label">{t.isActive ? 'Active' : 'Disabled'}</span>
                        </label>
                      </td>
                      <td className="tok-actions">
                        {isEditing ? (
                          <>
                            <button type="button" className="btn btn-sm btn-primary" disabled={busy || !isWhole(editing.number)} onClick={saveEdit}>Save</button>
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
                          </>
                        ) : confirmDelete === t.id ? (
                          <>
                            <span className="tok-confirm-text">Delete?</span>
                            <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => remove(t)}>Delete</button>
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmDelete(null)}>Cancel</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn btn-sm" onClick={() => setEditing({ id: t.id, number: String(t.number), note: t.note || '' })}>Edit</button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost tok-delete"
                              disabled={inUse}
                              title={inUse ? 'In use: it can be deleted once the ticket is closed' : 'Delete this token'}
                              onClick={() => setConfirmDelete(t.id)}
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
                  <tr><td colSpan={6} className="tok-muted tok-nomatch">No token matches.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="tok-note-text">
        A lost or damaged token: disable it rather than deleting it, so it cannot be used again if it turns up.
        A token is free again as soon as its ticket is closed or cancelled.
      </p>
      </>)}
    </div>
  );
};

export default TokensManagement;
