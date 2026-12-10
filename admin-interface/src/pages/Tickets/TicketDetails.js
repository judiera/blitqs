import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api from '../../api';
import Icon from '../../components/Icon';
import { useToast } from '../../components/ToastNotification';
import { statusBadge, statusLabel } from './ticketStatus';
import './TicketDetails.css';
import { ticketLabel } from '../../utils/ticketLabel';

/* Everything about one ticket: GET /tickets/:id/details (history, transfers, wrap-up, comments). */

const fmtDateTime = (v) => (v ? new Date(v).toLocaleString() : '—');
const fmtTime = (v) => (v ? new Date(v).toLocaleTimeString() : '—');

function fmtDuration(seconds) {
  if (seconds === null || seconds === undefined) return '—';
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m) return `${m} min ${String(r).padStart(2, '0')} s`;
  return `${r} s`;
}

const agentName = (a) => (a ? a.agentName : '—');
const serviceLabel = (svc) => (svc ? [...(svc.path || []), svc.name].join(' › ') : '—');

const EVENT_ICONS = {
  created: 'ticket',
  assigned: 'user',
  transferred: 'arrowRight',
  status: 'refresh',
  requeued: 'layers',
  called: 'monitor',
  shown: 'monitor',
  service: 'apps',
  other: 'alert'
};

// A STATUS UPDATE row says what happened through the status it moved to
const STATUS_EVENT = { 0: 'Back to new', 1: 'Resumed / accepted', 2: 'Put on hold', 3: 'Transfer started', 4: 'Closed', 5: 'Cancelled' };
const eventLabel = (e) => (e.type === 'status' ? STATUS_EVENT[e.statusID] || e.label : e.label);

const SLA_BADGE = { red: 'badge-danger', yellow: 'badge-warning', green: 'badge-success', gray: 'badge-gray' };

function Field({ label, children }) {
  return (
    <div className="td-field">
      <div className="td-field-label">{label}</div>
      <div className="td-field-value">{children}</div>
    </div>
  );
}

function TimeBreakdown({ times }) {
  const parts = [
    { key: 'waiting', label: 'Waiting in queue', seconds: times.waitingSeconds },
    { key: 'serving', label: 'With an agent', seconds: times.servingSeconds },
    { key: 'hold', label: 'On hold', seconds: times.holdSeconds },
    { key: 'transfer', label: 'Transfer pending', seconds: times.transferPendingSeconds }
  ];
  const total = parts.reduce((sum, p) => sum + (p.seconds || 0), 0);
  return (
    <div className="td-breakdown">
      <div className="td-bar" role="img" aria-label="Time spent in each status">
        {total > 0 && parts.filter(p => p.seconds > 0).map(p => (
          <div key={p.key} className={`td-bar-seg td-seg-${p.key}`} style={{ flexGrow: p.seconds }} title={`${p.label}: ${fmtDuration(p.seconds)}`} />
        ))}
      </div>
      <ul className="td-legend">
        {parts.map(p => (
          <li key={p.key}>
            <span className={`td-dot td-seg-${p.key}`} />
            <span className="td-legend-label">{p.label}</span>
            <span className="td-legend-value">{fmtDuration(p.seconds)}</span>
          </li>
        ))}
        <li className="td-legend-total">
          <span className="td-legend-label">Total (creation → {times.closedAt ? 'closing' : times.cancelledAt ? 'cancellation' : 'now'})</span>
          <span className="td-legend-value">{fmtDuration(times.totalSeconds)}</span>
        </li>
      </ul>
    </div>
  );
}

function HistoryDetail({ event }) {
  if (event.type === 'transferred') return <>{agentName(event.fromAgent)} → <strong>{agentName(event.agent)}</strong></>;
  if (event.type === 'service') return <>{serviceLabel(event.fromService)} → <strong>{serviceLabel(event.toService)}</strong></>;
  if (event.type === 'created') return <>Service: {serviceLabel(event.service)}</>;
  if (event.type === 'other') return <span className="td-muted">{event.message}</span>;
  return null;
}

const TicketDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/tickets/${id}/details`);
      setDetails(res.data);
      setError(null);
    } catch (err) {
      setError(err?.response?.status === 404 ? `Ticket ${id} does not exist.` : (err?.response?.data?.error || 'Could not load the ticket.'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const addComment = async (e) => {
    e.preventDefault();
    if (!comment.trim()) return;
    setSaving(true);
    try {
      await api.post(`/tickets/${id}/comments`, { text: comment });
      setComment('');
      toast.success('Comment added');
      load();
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Could not add the comment');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !details) {
    return <div className="page"><div className="loading-container"><div className="spinner" /></div></div>;
  }

  if (error && !details) {
    return (
      <div className="page">
        <div className="page-header">
          <h1 className="page-title">Ticket</h1>
          <div className="page-actions"><Link className="btn btn-secondary" to="/tickets">Back to tickets</Link></div>
        </div>
        <div className="alert alert-error">{error}</div>
      </div>
    );
  }

  const { ticket, service, agent, sla, times, handlers, transfers, serviceChanges, history, wrapUpCodes, comments, data } = details;
  const holds = history.filter(e => e.type === 'status' && e.statusID === 2).length;

  return (
    <div className="page td-page">
      <div className="page-header">
        <div>
          <h1 className="page-title td-title">
            Ticket #{ticketLabel(ticket)}
            <span className={`badge ${statusBadge(ticket.statusID)}`}>{statusLabel(ticket.statusID)}</span>
            {ticket.isPriority ? <span className="badge badge-danger">Priority</span> : null}
          </h1>
          <p className="page-subtitle">
            {serviceLabel(service)} · created {fmtDateTime(times.createdAt)} · internal ID {ticket.id}
          </p>
        </div>
        <div className="page-actions td-no-print">
          <button className="btn btn-secondary" onClick={() => navigate(-1)}>Back</button>
          <button className="btn btn-secondary" onClick={load} disabled={loading}>
            <Icon name="refresh" /> Refresh
          </button>
          <button className="btn btn-secondary" onClick={() => window.print()}>Print</button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="td-grid">
        <section className="card td-card">
          <h2 className="td-card-title">Service</h2>
          <Field label="Current service">{service ? service.name : '—'}</Field>
          {service?.path?.length > 0 && <Field label="Folder">{service.path.join(' › ')}</Field>}
          <Field label="Titles">
            {service ? [service.title_fr, service.title_mg, service.title_en].filter(Boolean).join(' / ') || '—' : '—'}
          </Field>
          <Field label="Service changes">
            {serviceChanges.length === 0 ? 'None' : serviceChanges.map((c, i) => (
              <div key={i}>{fmtTime(c.at)}: {serviceLabel(c.from)} → {serviceLabel(c.to)} ({agentName(c.by)})</div>
            ))}
          </Field>
        </section>

        <section className="card td-card">
          <h2 className="td-card-title">Agent in charge</h2>
          <Field label="Agent">{agentName(agent)}</Field>
          <Field label="Counter">{ticket.counterName || '—'}</Field>
          <Field label="Screens">{ticket.screenId || (ticket.showingLabel ? 'All screens' : '—')}</Field>
          <Field label="Handled by">
            {handlers.length === 0 ? 'Nobody yet' : (
              <ol className="td-handlers">
                {handlers.map((h, i) => (
                  <li key={i}>
                    <strong>{h.agent.agentName}</strong>
                    <span className="td-muted"> · {h.via === 'transferred' ? 'transfer' : 'took it'} at {fmtTime(h.since)}</span>
                  </li>
                ))}
              </ol>
            )}
          </Field>
          <Field label="Transfers">{transfers.length}</Field>
          <Field label="Holds">{holds}</Field>
        </section>

        <section className="card td-card">
          <h2 className="td-card-title">
            SLA
            {sla.hasSLA && <span className={`badge ${SLA_BADGE[sla.color] || 'badge-gray'}`}>{sla.statusText}</span>}
          </h2>
          {sla.hasSLA ? (
            <>
              <Field label="Waiting">
                <span className={sla.isWaitingSLABreached ? 'td-breach' : ''}>{sla.waitingTimeElapsed} min</span> / max {sla.maxWaitingTime} min
              </Field>
              <Field label="Resolving (hold excluded)">
                <span className={sla.isResolvingSLABreached ? 'td-breach' : ''}>{sla.resolvingTimeElapsed} min</span> / max {sla.isPriority ? sla.maxResolvingTimePriority : sla.maxResolvingTimeRegular} min
                {sla.isPriority ? ' (priority)' : ''}
              </Field>
            </>
          ) : <p className="td-muted">No SLA for this service.</p>}
        </section>

        <section className="card td-card">
          <h2 className="td-card-title">Key times</h2>
          <Field label="Created">{fmtDateTime(times.createdAt)}</Field>
          <Field label="First taken by an agent">{fmtDateTime(times.firstTakenAt)}</Field>
          <Field label="First called on screen">{fmtDateTime(times.firstCalledAt)}</Field>
          <Field label="Last shown on screen">{fmtDateTime(times.lastShownAt)}</Field>
          {times.closedAt && <Field label="Closed">{fmtDateTime(times.closedAt)}</Field>}
          {times.cancelledAt && <Field label="Cancelled">{fmtDateTime(times.cancelledAt)}</Field>}
        </section>
      </div>

      <section className="card td-card td-wide">
        <h2 className="td-card-title">Time spent</h2>
        <TimeBreakdown times={times} />
      </section>

      <div className="td-grid td-grid-2">
        <section className="card td-card">
          <h2 className="td-card-title">Wrap-up codes <span className="td-count">{wrapUpCodes.length}</span></h2>
          {wrapUpCodes.length === 0 ? <p className="td-muted">No wrap-up code.</p> : (
            <ul className="td-list">
              {wrapUpCodes.map(w => (
                <li key={w.id}>
                  <div>{w.missing ? <em>Code #{w.id} (deleted)</em> : [w.N1, w.N2, w.N3].filter(Boolean).join(' › ')}</div>
                  <div className="td-muted">{fmtDateTime(w.at)}</div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card td-card">
          <h2 className="td-card-title">Comments <span className="td-count">{comments.length}</span></h2>
          {comments.length === 0 ? <p className="td-muted">No comment.</p> : (
            <ul className="td-list">
              {comments.map(c => (
                <li key={c.id}>
                  <div className="td-comment-meta">
                    <strong>{c.author ? c.author.agentName : 'Unknown'}</strong>
                    <span className="td-muted">{fmtDateTime(c.at)}</span>
                  </div>
                  <div className="td-comment-text">{c.text}</div>
                </li>
              ))}
            </ul>
          )}
          <form className="td-comment-form td-no-print" onSubmit={addComment}>
            <textarea
              className="form-textarea"
              rows={3}
              maxLength={4000}
              placeholder="Add a comment…"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              aria-label="New comment"
            />
            <button className="btn btn-primary" type="submit" disabled={saving || !comment.trim()}>
              {saving ? 'Saving…' : 'Add comment'}
            </button>
          </form>
        </section>
      </div>

      {data.length > 0 && (
        <section className="card td-card td-wide">
          <h2 className="td-card-title">Ticket data</h2>
          <ul className="td-list">
            {data.map(d => (
              <li key={d.id}>
                <Field label="Problem">{d.problem}</Field>
                <Field label="Solution">{d.solution}</Field>
                {d.otherInformation && <Field label="Other information">{d.otherInformation}</Field>}
                <div className="td-muted">{fmtDateTime(d.at)}</div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card td-card td-wide">
        <h2 className="td-card-title">History <span className="td-count">{history.length}</span></h2>
        {history.length === 0 ? <p className="td-muted">No history recorded for this ticket.</p> : (
          <div className="table-container">
            <table className="table td-history">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Event</th>
                  <th>Status</th>
                  <th>Agent</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {history.map(e => (
                  <tr key={e.id} className={`td-ev-${e.type}`}>
                    <td className="td-nowrap">{fmtDateTime(e.at)}</td>
                    <td className="td-nowrap">
                      <span className="td-ev"><Icon name={EVENT_ICONS[e.type] || 'alert'} size={14} />{eventLabel(e)}</span>
                    </td>
                    <td><span className={`badge ${statusBadge(e.statusID)}`}>{statusLabel(e.statusID)}</span></td>
                    <td>{agentName(e.agent)}</td>
                    <td><HistoryDetail event={e} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default TicketDetails;
