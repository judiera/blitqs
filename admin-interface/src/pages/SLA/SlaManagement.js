import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { useToast } from '../../components/ToastNotification';
import './SlaManagement.css';

const errorText = (err, fallback) => err?.response?.data?.error || err?.response?.data?.message || fallback;

const MAX_MINUTES = 1440; // same limit as the backend (routes/slas.js)
const EMPTY_FORM = { slaName: '', maxWaitingTime: 15, maxResolvingTimeRegular: 30, maxResolvingTimePriority: 20 };
const TIME_FIELDS = [
  { key: 'maxWaitingTime', label: 'Max waiting', help: 'From ticket creation until an agent takes it' },
  { key: 'maxResolvingTimeRegular', label: 'Max handling', help: 'From the agent taking it until closing (time on hold excluded)' },
  { key: 'maxResolvingTimePriority', label: 'Max handling (priority)', help: 'Same, for priority tickets' },
];

const validMinutes = (v) => Number.isInteger(Number(v)) && v !== '' && Number(v) >= 1 && Number(v) <= MAX_MINUTES;
const formValid = (f) => f.slaName.trim() && TIME_FIELDS.every(t => validMinutes(f[t.key]));
const serviceName = (s) => s.title_en || s.title_fr || s.title_mg || s.description || `Service #${s.serviceCode}`;

function MinutesInput({ value, onChange, label, id }) {
  return (
    <div className="sla-minutes">
      <input
        id={id}
        className={`form-input sla-minutes-input${validMinutes(value) ? '' : ' is-invalid'}`}
        type="number"
        min={1}
        max={MAX_MINUTES}
        step={1}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
      />
      <span className="sla-unit">min</span>
    </div>
  );
}

/**
 * SLA profiles: maximum waiting and handling times. Each service picks one profile (Services
 * page) or None, and then its tickets have no SLA.
 */
const SlaManagement = () => {
  const toast = useToast();
  const [slas, setSlas] = useState([]);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY_FORM);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);   // copy of the profile being edited
  const [busyId, setBusyId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const load = useCallback(async () => {
    try {
      const [res, svc] = await Promise.all([
        api.get('/slas'),
        api.get('/services').catch(() => ({ data: [] })),
      ]);
      setSlas(res.data || []);
      setServices(Array.isArray(svc.data) ? svc.data : []);
    } catch (err) {
      toast.error(errorText(err, 'Could not load the SLAs'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { load(); }, [load]);

  // Services that give tickets (not folders) and have no SLA
  const withoutSla = useMemo(
    () => services.filter(s => s.hasChild !== 'yes' && s.hasChild !== true && (s.slaID === null || s.slaID === undefined)),
    [services]
  );

  const create = async (e) => {
    e.preventDefault();
    if (!formValid(form)) return;
    setCreating(true);
    try {
      await api.post('/slas', { ...form, slaName: form.slaName.trim() });
      toast.success(`SLA "${form.slaName.trim()}" created`);
      setForm(EMPTY_FORM);
      await load();
    } catch (err) {
      toast.error(errorText(err, 'Could not create the SLA'));
    } finally {
      setCreating(false);
    }
  };

  const saveEdit = async () => {
    if (!editing || !formValid(editing)) return;
    const original = slas.find(s => s.slaID === editing.slaID);
    const changes = {};
    if (editing.slaName.trim() !== original.slaName) changes.slaName = editing.slaName.trim();
    TIME_FIELDS.forEach(({ key }) => { if (Number(editing[key]) !== original[key]) changes[key] = Number(editing[key]); });
    if (!Object.keys(changes).length) { setEditing(null); return; }
    setBusyId(editing.slaID);
    try {
      await api.put(`/slas/${editing.slaID}`, changes);
      toast.success('SLA saved');
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(errorText(err, 'Could not save the SLA'));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (sla) => {
    setBusyId(sla.slaID);
    try {
      await api.delete(`/slas/${sla.slaID}`);
      toast.success(`SLA "${sla.slaName}" deleted`);
      setConfirmDelete(null);
      await load();
    } catch (err) {
      toast.error(errorText(err, 'Could not delete the SLA'));
    } finally {
      setBusyId(null);
    }
  };

  const editKey = (e) => {
    if (e.key === 'Enter') saveEdit();
    if (e.key === 'Escape') setEditing(null);
  };

  return (
    <div className="page sla-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">SLA</h1>
          <p className="page-subtitle">
            Service levels: how long a customer may wait, and how long an agent may take. Each service uses one
            profile, chosen on the <Link to="/services">Services</Link> page, or <em>None</em> for no SLA.
          </p>
        </div>
      </div>

      <form className="card sla-create" onSubmit={create}>
        <div className="sla-create-field sla-create-name">
          <label className="form-label" htmlFor="sla-new-name">New SLA</label>
          <input
            id="sla-new-name"
            className="form-input"
            placeholder="e.g. Standard, Express, Corporate"
            maxLength={100}
            value={form.slaName}
            onChange={(e) => setForm({ ...form, slaName: e.target.value })}
          />
        </div>
        {TIME_FIELDS.map(t => (
          <div key={t.key} className="sla-create-field">
            <label className="form-label" htmlFor={`sla-new-${t.key}`} title={t.help}>{t.label}</label>
            <MinutesInput id={`sla-new-${t.key}`} label={t.label} value={form[t.key]} onChange={(v) => setForm({ ...form, [t.key]: v })} />
          </div>
        ))}
        <button type="submit" className="btn btn-primary" disabled={creating || !formValid(form)}>
          {creating ? 'Adding…' : '+ Add SLA'}
        </button>
      </form>

      <div className="card">
        {loading ? (
          <div className="sla-empty">Loading…</div>
        ) : !slas.length ? (
          <div className="sla-empty">
            <strong>No SLA yet</strong>
            <p>Create a profile above, then choose it for your services.</p>
          </div>
        ) : (
          <div className="table-container sla-table-wrap">
            <table className="table sla-table">
              <thead>
                <tr>
                  <th>Name</th>
                  {TIME_FIELDS.map(t => <th key={t.key} title={t.help}>{t.label}</th>)}
                  <th>Used by</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {slas.map(s => {
                  const isEditing = editing?.slaID === s.slaID;
                  const busy = busyId === s.slaID;
                  const used = s.services || [];
                  return (
                    <tr key={s.slaID}>
                      <td>
                        {isEditing ? (
                          <input
                            className="form-input sla-inline-name"
                            autoFocus
                            maxLength={100}
                            value={editing.slaName}
                            aria-label="SLA name"
                            onChange={(e) => setEditing({ ...editing, slaName: e.target.value })}
                            onKeyDown={editKey}
                          />
                        ) : <span className="sla-name">{s.slaName}</span>}
                      </td>
                      {TIME_FIELDS.map(t => (
                        <td key={t.key} className="sla-num" onKeyDown={isEditing ? editKey : undefined}>
                          {isEditing ? (
                            <MinutesInput label={`${t.label} of ${s.slaName}`} value={editing[t.key]} onChange={(v) => setEditing({ ...editing, [t.key]: v })} />
                          ) : `${s[t.key]} min`}
                        </td>
                      ))}
                      <td>
                        {used.length ? (
                          <div className="sla-services">
                            {used.map(u => <span key={u.serviceCode} className="badge badge-primary">{u.name}</span>)}
                          </div>
                        ) : <span className="sla-muted">No service</span>}
                      </td>
                      <td className="sla-actions">
                        {isEditing ? (
                          <>
                            <button type="button" className="btn btn-sm btn-primary" disabled={busy || !formValid(editing)} onClick={saveEdit}>Save</button>
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
                          </>
                        ) : confirmDelete === s.slaID ? (
                          <>
                            <span className="sla-confirm-text">Delete?</span>
                            <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => remove(s)}>Delete</button>
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmDelete(null)}>Cancel</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn btn-sm" onClick={() => setEditing({ ...s })}>Edit</button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost sla-delete"
                              disabled={used.length > 0}
                              title={used.length ? 'Used by services: choose another SLA for them first' : 'Delete this SLA'}
                              onClick={() => setConfirmDelete(s.slaID)}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!loading && (
        <div className="card sla-none">
          <h2 className="sla-section-title">Services without SLA <span className="sla-count">{withoutSla.length}</span></h2>
          {withoutSla.length ? (
            <>
              <p className="sla-muted">Their tickets are never late: no waiting or handling limit, no breach alert.</p>
              <div className="sla-services">
                {withoutSla.map(s => (
                  <Link key={s.serviceCode} className="badge badge-gray" to={`/services/${s.serviceCode}`}>{serviceName(s)}</Link>
                ))}
              </div>
            </>
          ) : <p className="sla-muted">Every service has an SLA.</p>}
        </div>
      )}
    </div>
  );
};

export default SlaManagement;
