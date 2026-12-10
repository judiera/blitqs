import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api';
import { useToast } from '../../components/ToastNotification';
import ScreenPicker, { screensLabel } from '../../components/ScreenPicker';
import './CountersManagement.css';

const errorText = (err, fallback) => err?.response?.data?.error || err?.response?.data?.message || fallback;

/**
 * Counters (guichets). Names are free text ("Caisse 05", "Urgent 001"…).
 * Agents choose the counter they work at from the Agent Caller.
 */
const CountersManagement = () => {
  const toast = useToast();
  const [counters, setCounters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [newName, setNewName] = useState('');
  const [newScreen, setNewScreen] = useState(null); // "1,3" or null = all screens
  const [screens, setScreens] = useState([]);       // known screens (numbers and names)
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);   // { id, name, screenID }
  const [busyId, setBusyId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const load = useCallback(async () => {
    try {
      const [res, scr] = await Promise.all([
        api.get('/counters'),
        api.get('/display-configs/screens').catch(() => ({ data: [] })),
      ]);
      setCounters(res.data || []);
      setScreens(scr.data || []);
    } catch (err) {
      toast.error(errorText(err, 'Could not load counters'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? counters.filter(c => c.name.toLowerCase().includes(q) || (c.agents || []).some(a => a.agentName.toLowerCase().includes(q))) : counters;
  }, [counters, search]);

  const stats = useMemo(() => ({
    total: counters.length,
    active: counters.filter(c => c.isActive).length,
    staffed: counters.filter(c => (c.agents || []).length > 0).length,
  }), [counters]);

  const create = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    try {
      await api.post('/counters', { name, screenID: newScreen });
      toast.success(`Counter "${name}" created`);
      setNewName('');
      setNewScreen(null);
      await load();
    } catch (err) {
      toast.error(errorText(err, 'Could not create the counter'));
    } finally {
      setCreating(false);
    }
  };

  const update = async (id, changes, successText) => {
    setBusyId(id);
    try {
      const res = await api.put(`/counters/${id}`, changes);
      if (res.data?.released) toast.info(`${res.data.released} agent(s) released from this counter`);
      if (successText) toast.success(successText);
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(errorText(err, 'Could not update the counter'));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (counter) => {
    setBusyId(counter.id);
    try {
      await api.delete(`/counters/${counter.id}`);
      toast.success(`Counter "${counter.name}" deleted`);
      setConfirmDelete(null);
      await load();
    } catch (err) {
      toast.error(errorText(err, 'Could not delete the counter'));
    } finally {
      setBusyId(null);
    }
  };

  const saveEdit = () => {
    if (!editing) return;
    const original = counters.find(c => c.id === editing.id);
    const changes = {};
    if (editing.name.trim() !== original.name) changes.name = editing.name;
    if ((editing.screenID || '') !== (original.screenID || '')) changes.screenID = editing.screenID || null; // null = all screens
    if (!Object.keys(changes).length) { setEditing(null); return; }
    update(editing.id, changes, 'Counter saved');
  };

  return (
    <div className="page ctr-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Counters</h1>
          <p className="page-subtitle">Service points (guichets). Each counter shows its calls on one or more display screens, or on all of them.</p>
        </div>
      </div>

      <form className="card ctr-create" onSubmit={create}>
        <div className="ctr-create-field ctr-create-name">
          <label className="form-label" htmlFor="ctr-new-name">New counter</label>
          <input
            id="ctr-new-name"
            className="form-input"
            placeholder="e.g. Caisse 05, Urgent 001, Accueil"
            maxLength={50}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
        </div>
        <div className="ctr-create-field ctr-create-screens">
          <span className="form-label">Display screens</span>
          <ScreenPicker screens={screens} value={newScreen} onChange={setNewScreen} ariaLabel="Screens of the new counter" />
        </div>
        <button type="submit" className="btn btn-primary" disabled={creating || !newName.trim()}>
          {creating ? 'Adding…' : '+ Add counter'}
        </button>
      </form>

      <div className="card">
        <div className="ctr-toolbar">
          <input
            type="search"
            className="form-input ctr-search"
            placeholder="Search counters or agents"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="ctr-stats">
            <span><strong>{stats.total}</strong> counters</span>
            <span><strong>{stats.active}</strong> active</span>
            <span><strong>{stats.staffed}</strong> staffed now</span>
          </div>
        </div>

        {loading ? (
          <div className="ctr-empty">Loading…</div>
        ) : !counters.length ? (
          <div className="ctr-empty">
            <strong>No counters yet</strong>
            <p>Create the service points of the branch above. Agents will then choose theirs in the Agent Caller.</p>
          </div>
        ) : (
          <div className="table-container ctr-table-wrap">
            <table className="table ctr-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Display screens</th>
                  <th>Agents working here</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {visible.map(c => {
                  const isEditing = editing?.id === c.id;
                  const busy = busyId === c.id;
                  return (
                    <tr key={c.id} className={c.isActive ? '' : 'is-inactive'}>
                      <td>
                        {isEditing ? (
                          <input
                            className="form-input ctr-inline-input"
                            autoFocus
                            maxLength={50}
                            value={editing.name}
                            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                            onKeyDown={(e) => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEditing(null); }}
                          />
                        ) : (
                          <span className="ctr-name">{c.name}</span>
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <ScreenPicker screens={screens} value={editing.screenID || null} ariaLabel={`Screens of ${c.name}`}
                            onChange={(v) => setEditing({ ...editing, screenID: v || '' })} />
                        ) : c.screenID ? screensLabel(c.screenID, screens) : <span className="ctr-muted">All screens</span>}
                      </td>
                      <td>
                        {(c.agents || []).length ? (
                          <div className="ctr-agents">
                            {c.agents.map(a => <span key={a.agentID} className="badge badge-primary">{a.agentName}</span>)}
                          </div>
                        ) : <span className="ctr-muted">Free</span>}
                      </td>
                      <td>
                        <label className="ctr-switch" title={c.isActive ? 'Disable: agents can no longer choose it' : 'Enable'}>
                          <input
                            type="checkbox"
                            checked={c.isActive}
                            disabled={busy}
                            onChange={(e) => update(c.id, { isActive: e.target.checked }, e.target.checked ? `"${c.name}" enabled` : `"${c.name}" disabled`)}
                          />
                          <span className="ctr-switch-track" />
                          <span className="ctr-switch-label">{c.isActive ? 'Active' : 'Disabled'}</span>
                        </label>
                      </td>
                      <td className="ctr-actions">
                        {isEditing ? (
                          <>
                            <button type="button" className="btn btn-sm btn-primary" disabled={busy || !editing.name.trim()} onClick={saveEdit}>Save</button>
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
                          </>
                        ) : confirmDelete === c.id ? (
                          <>
                            <span className="ctr-confirm-text">
                              {(c.agents || []).length ? `${c.agents.length} agent(s) will be released.` : 'Delete?'}
                            </span>
                            <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => remove(c)}>Delete</button>
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmDelete(null)}>Cancel</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn btn-sm" onClick={() => setEditing({ id: c.id, name: c.name, screenID: c.screenID || '' })}>Edit</button>
                            <button type="button" className="btn btn-sm btn-ghost ctr-delete" onClick={() => setConfirmDelete(c.id)}>Delete</button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!visible.length && (
                  <tr><td colSpan={5} className="ctr-muted ctr-nomatch">No counter matches “{search}”.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default CountersManagement;
