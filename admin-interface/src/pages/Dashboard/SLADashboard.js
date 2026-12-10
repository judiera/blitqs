import React, { useEffect, useState } from 'react';
import api from '../../api';
import './SLADashboard.css';
import { ticketLabel } from '../../utils/ticketLabel';

const SLADashboard = () => {
  const [slaMetrics, setSLAMetrics] = useState({
    onTrack: 0,
    warning: 0,
    breached: 0,
    noSLA: 0,
    totalTickets: 0,
    breachRate: 0
  });
  const [breachedTickets, setBreachedTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadSLAMetrics();
    const interval = setInterval(loadSLAMetrics, 300000); // Refresh every 5 minutes
    return () => clearInterval(interval);
  }, []);

  const loadSLAMetrics = async () => {
    try {
      setRefreshing(true);
      setLoading(true);
      setError(null);

      // Fetch today's tickets with SLA data
      const res = await api.get('/tickets/list', {
        params: {
          page: 1,
          limit: 1000 // Get all tickets (adjust if needed)
        }
      });

      const tickets = res.data.tickets || [];
      
      let onTrack = 0;
      let warning = 0;
      let breached = 0;
      let noSLA = 0;
      const breachedList = [];

      tickets.forEach(ticket => {
        if (!ticket.sla || !ticket.sla.hasSLA) {
          noSLA++;
        } else if (ticket.sla.isWaitingSLABreached || ticket.sla.isResolvingSLABreached) {
          breached++;
          breachedList.push(ticket);
        } else if (ticket.sla.color === 'yellow') {
          warning++;
        } else {
          onTrack++;
        }
      });

      const totalTickets = tickets.length;
      const breachRate = totalTickets > 0 ? Math.round((breached / totalTickets) * 100) : 0;

      setSLAMetrics({
        onTrack,
        warning,
        breached,
        noSLA,
        totalTickets,
        breachRate
      });

      setBreachedTickets(breachedList.slice(0, 10)); // Show top 10 breached
    } catch (err) {
      console.error('Error loading SLA metrics:', err);
      setError('Failed to load SLA metrics');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const getServiceName = (ticket) => {
    // Would need to store service names, for now just show serviceID
    return `Service #${ticket.serviceID}`;
  };

  const formatTimeRemaining = (minutes) => {
    if (minutes < 0) {
      return `⚠️ ${Math.abs(minutes)}m over`;
    }
    return `${minutes}m left`;
  };

  return (
    <div className="sla-dashboard">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <h2>SLA Dashboard</h2>
        <button 
          className="refresh-button" 
          onClick={loadSLAMetrics} 
          disabled={refreshing}
          title="Refresh SLA metrics"
          style={{ padding: '0.5rem 1rem', cursor: refreshing ? 'not-allowed' : 'pointer' }}
        >
          {refreshing ? '🔄 Refreshing...' : '🔄 Refresh'}
        </button>
      </div>

      {loading && <div className="loading">Loading SLA metrics...</div>}
      {error && <div className="alert alert-error">{error}</div>}

      {!loading && (
        <>
          {/* Metrics Cards */}
          <div className="sla-metrics-grid">
            <div className="metric-card on-track">
              <div className="metric-value">{slaMetrics.onTrack}</div>
              <div className="metric-label">On Track 🟢</div>
              <div className="metric-percent">{slaMetrics.totalTickets > 0 ? Math.round((slaMetrics.onTrack / slaMetrics.totalTickets) * 100) : 0}%</div>
            </div>

            <div className="metric-card warning">
              <div className="metric-value">{slaMetrics.warning}</div>
              <div className="metric-label">Warning 🟡</div>
              <div className="metric-percent">{slaMetrics.totalTickets > 0 ? Math.round((slaMetrics.warning / slaMetrics.totalTickets) * 100) : 0}%</div>
            </div>

            <div className="metric-card breached">
              <div className="metric-value">{slaMetrics.breached}</div>
              <div className="metric-label">Breached 🔴</div>
              <div className="metric-percent">{slaMetrics.breachRate}%</div>
            </div>

            <div className="metric-card no-sla">
              <div className="metric-value">{slaMetrics.noSLA}</div>
              <div className="metric-label">No SLA ⚪</div>
              <div className="metric-percent">{slaMetrics.totalTickets > 0 ? Math.round((slaMetrics.noSLA / slaMetrics.totalTickets) * 100) : 0}%</div>
            </div>
          </div>

          {/* Overall Status Bar */}
          <div className="sla-status-bar">
            <div className="status-title">Overall SLA Health</div>
            <div className="status-bar">
              {slaMetrics.totalTickets > 0 ? (
                <>
                  <div 
                    className="status-segment on-track" 
                    style={{ width: `${(slaMetrics.onTrack / slaMetrics.totalTickets) * 100}%` }}
                    title={`On Track: ${slaMetrics.onTrack}`}
                  ></div>
                  <div 
                    className="status-segment warning" 
                    style={{ width: `${(slaMetrics.warning / slaMetrics.totalTickets) * 100}%` }}
                    title={`Warning: ${slaMetrics.warning}`}
                  ></div>
                  <div 
                    className="status-segment breached" 
                    style={{ width: `${(slaMetrics.breached / slaMetrics.totalTickets) * 100}%` }}
                    title={`Breached: ${slaMetrics.breached}`}
                  ></div>
                  <div 
                    className="status-segment no-sla" 
                    style={{ width: `${(slaMetrics.noSLA / slaMetrics.totalTickets) * 100}%` }}
                    title={`No SLA: ${slaMetrics.noSLA}`}
                  ></div>
                </>
              ) : (
                <div className="status-segment no-data">No data</div>
              )}
            </div>
            <div className="status-label">
              Total: {slaMetrics.totalTickets} | Breach Rate: {slaMetrics.breachRate}%
            </div>
          </div>

          {/* Breached Tickets Table */}
          {slaMetrics.breached > 0 && (
            <div className="breached-tickets-section">
              <h3>🔴 Breached SLAs (Top 10)</h3>
              <table className="breached-table">
                <thead>
                  <tr>
                    <th>Ticket #</th>
                    <th>Service</th>
                    <th>Status</th>
                    <th>Agent</th>
                    <th>Breach Type</th>
                    <th>Breach Time</th>
                    <th>SLA Time</th>
                  </tr>
                </thead>
                <tbody>
                  {breachedTickets.map(ticket => {
                    const sla = ticket.sla;
                    const isWaitingBreach = sla.isWaitingSLABreached;
                    const isResolvingBreach = sla.isResolvingSLABreached;

                    return (
                      <tr key={ticket.id} className="breach-row">
                        <td className="ticket-number">#{ticketLabel(ticket)}</td>
                        <td>{getServiceName(ticket)}</td>
                        <td>
                          <span className={`status-badge status-${ticket.statusID}`}>
                            {ticket.statusID === 0 ? 'NEW' : ticket.statusID === 1 ? 'ASSIGNED' : 'OTHER'}
                          </span>
                        </td>
                        <td>{ticket.agentID || '-'}</td>
                        <td>
                          {isWaitingBreach && <span className="breach-badge waiting">Waiting</span>}
                          {isResolvingBreach && <span className="breach-badge resolving">Resolving</span>}
                        </td>
                        <td>
                          {isWaitingBreach && (
                            <span className="breach-time">
                              +{sla.waitingTimeElapsed - sla.maxWaitingTime}m
                            </span>
                          )}
                          {isResolvingBreach && (
                            <span className="breach-time">
                              +{sla.resolvingTimeElapsed - (sla.isPriority ? sla.maxResolvingTimePriority : sla.maxResolvingTimeRegular)}m
                            </span>
                          )}
                        </td>
                        <td>
                          {isWaitingBreach && <span>{sla.maxWaitingTime}m</span>}
                          {isResolvingBreach && (
                            <span>
                              {sla.isPriority ? sla.maxResolvingTimePriority : sla.maxResolvingTimeRegular}m
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* No Breaches Message */}
          {slaMetrics.breached === 0 && slaMetrics.totalTickets > 0 && (
            <div className="no-breaches-message">
              ✅ All SLAs are on track! No breaches detected.
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default SLADashboard;
