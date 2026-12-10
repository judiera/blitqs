import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { decodeToken } from '../../api';
import Icon from '../../components/Icon';
import '../Setup/SetupWizard.css';
import ConnectedScreensWidget from '../../components/ConnectedScreensWidget';
import SLADashboard from './SLADashboard';
import { pro, useModules } from '../../modules';
import './Dashboard.css';
import { ticketLabel } from '../../utils/ticketLabel';

const Dashboard = () => {
  const [stats, setStats] = useState({
    waiting: 0,
    serving: 0,
    completed: 0,
    total: 0,
    hold: 0,
    cancelled: 0,
    orphanServices: 0
  });
  const [recentTickets, setRecentTickets] = useState([]);
  const [topDemanded, setTopDemanded] = useState([]);
  const [topTimeConsuming, setTopTimeConsuming] = useState([]);
  const [orphanServices, setOrphanServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const isAdmin = decodeToken(localStorage.getItem('token') || '')?.role === 'admin';
  const modules = useModules();
  const [setupPending, setSetupPending] = useState(false);

  // Admins: invite to the setup wizard until it has been finished once
  useEffect(() => {
    if (!isAdmin) return;
    api.get('/sitepreferences/setup_completed_at')
      .then(res => setSetupPending(!res.data?.value))
      .catch(err => setSetupPending(err.response?.status === 404));
  }, [isAdmin]);

  useEffect(() => {
    loadDashboardData();
    const interval = setInterval(loadDashboardData, 300000); // Refresh every 5 minutes
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const loadDashboardData = async () => {
    try {
      setRefreshing(true);
      const [statsRes, ticketsRes, dailyStatsRes, analyticsRes, orphanServicesRes] = await Promise.all([
        api.get('/tickets/stats'),
        api.get('/tickets/list'),
        api.get('/tickets/dailyStats'),
        api.get('/tickets/serviceAnalytics'),
        api.get('/services/analytics/orphans')
      ]);

      const apiStats = statsRes.data || {};
      const dailyStats = dailyStatsRes.data || {};
      const allTickets = ticketsRes.data?.tickets || [];

      // Count tickets by status (statusID: 0=NEW, 1=ASSIGNED, 2=HOLD, 4=CLOSED, 5=CANCELLED)
      const servingCount = allTickets.filter(t => t.statusID === 1).length;
      const holdCount = allTickets.filter(t => t.statusID === 2).length;
      const cancelledCount = allTickets.filter(t => t.statusID === 5).length;

      // Map API response to dashboard stats
      const orphanServicesData = orphanServicesRes.data || {};
      setStats({
        waiting: apiStats.openTickets || 0,
        serving: servingCount,
        completed: dailyStats.closedTickets || 0,
        total: dailyStats.totalTickets || 0,
        hold: holdCount,
        cancelled: cancelledCount,
        orphanServices: orphanServicesData.count || 0
      });

      // Store orphan services
      setOrphanServices(orphanServicesData.services || []);

      // Get only the 5 most recent tickets
      setRecentTickets(allTickets.slice(0, 5));

      // Set service analytics
      const analytics = analyticsRes.data || {};
      setTopDemanded(analytics.topDemanded || []);
      setTopTimeConsuming(analytics.topTimeConsuming || []);
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const quickActions = [
    { label: 'View All Tickets', path: '/tickets', icon: '🎫', color: '#3498db' },
    { label: 'SLA Analytics', path: '/analytics', icon: '📊', color: '#16a085', module: 'reports' },
    { label: 'Counter Forecast', path: '/counter-forecast', icon: '🎯', color: '#10b981' },
    { label: 'Agent Ticket Caller', path: '/agent/caller', icon: '📞', color: '#667eea' },
    { label: 'Manage Services', path: '/services', icon: '⚙️', color: '#9b59b6' },
    { label: 'Manage Agents', path: '/agents', icon: '👥', color: '#e74c3c' },

    // { label: 'Display Screen', path: '/display', icon: '📺', color: '#f39c12' },
  ];

  const agentName = localStorage.getItem('agentName') || 'Admin';

  return (
    <div className="page dashboard-page">
      <div className="page-header">
        <div className="welcome-content">
          <h1 className="page-title">Welcome back, <span className="agent-name">{agentName}</span></h1>
          <p className="page-subtitle">Here's what's happening today in the system</p>
        </div>
        <div className="page-actions">
          <div style={{ textAlign: 'right', marginRight: 'var(--spacing-md)' }}>
            <div className="current-time" style={{ fontSize: 'var(--font-size-xl)', fontWeight: 600 }}>{currentTime.toLocaleTimeString()}</div>
            <div className="current-date" style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-tertiary)' }}>{currentTime.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</div>
          </div>
          <button
            className="btn btn-outline"
            onClick={loadDashboardData}
            disabled={refreshing}
          >
            {refreshing ? '↻ Refreshing...' : '↻ Refresh Data'}
          </button>
        </div>
      </div>

      {setupPending && (
        <div className="setup-banner">
          <Icon name="wand" size={20} />
          <div>
            <strong>Set up the platform</strong>
            <div className="page-subtitle">Screens, counters, agents, appearance and printing in a few steps.</div>
          </div>
          <Link className="btn btn-primary" to="/setup">Open the setup wizard <Icon name="arrowRight" size={14} /></Link>
        </div>
      )}

      {/* BlitQS Pro panels (Counters & agents), while their module is licensed */}
      {(pro?.dashboardPanels || []).filter(p => modules.has(p.module)).map(({ module, Component }) => <Component key={module} isAdmin={isAdmin} />)}

      {/* Orphan Services Alert */}
      {orphanServices.length > 0 && (
        <div className="orphan-services-section">
          <div className="section-header alert-header">
            <h2>⚠️ Orphan Services - Requires Action</h2>
            <span className="alert-badge">{orphanServices.length} service{orphanServices.length > 1 ? 's' : ''}</span>
          </div>
          <div className="orphan-services-warning">
            <p>The following services have no agents eligible to handle them. Customers can select these services but no agent can process them.</p>
          </div>
          <div className="orphan-services-list">
            {orphanServices.map(service => (
              <div key={service.serviceCode} className="orphan-service-card">
                <div className="orphan-service-icon">🚫</div>
                <div className="orphan-service-info">
                  <div className="orphan-service-title">
                    {service.title_en || service.title_fr || service.title_mg || service.description || `Service #${service.serviceCode}`}
                  </div>
                  <div className="orphan-service-meta">
                    <span className="orphan-service-code">Code: {service.serviceCode}</span>
                    {service.description_en && <span className="orphan-service-desc">{service.description_en}</span>}
                  </div>
                </div>
                <Link to="/agents" className="orphan-service-action">
                  Assign Agents →
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card waiting">
          <div className="stat-icon">⏳</div>
          <h3>Waiting</h3>
          <p className="stat-value">{stats.waiting}</p>
        </div>
        <div className="stat-card serving">
          <div className="stat-icon">▶️</div>
          <h3>Serving</h3>
          <p className="stat-value">{stats.serving}</p>
        </div>
        <div className="stat-card hold">
          <div className="stat-icon">⏸️</div>
          <h3>On Hold</h3>
          <p className="stat-value">{stats.hold}</p>
        </div>
        <div className="stat-card completed">
          <div className="stat-icon">✅</div>
          <h3>Completed</h3>
          <p className="stat-value">{stats.completed}</p>
        </div>
        <div className="stat-card cancelled">
          <div className="stat-icon">❌</div>
          <h3>Cancelled</h3>
          <p className="stat-value">{stats.cancelled}</p>
        </div>
        <div className="stat-card total">
          <div className="stat-icon">📊</div>
          <h3>Total</h3>
          <p className="stat-value">{stats.total}</p>
        </div>
        <div className={`stat-card orphan-services ${stats.orphanServices > 0 ? 'alert' : ''}`}>
          <div className="stat-icon">⚠️</div>
          <h3>Orphans</h3>
          <p className="stat-value">{stats.orphanServices}</p>
        </div>
      </div>

      <div className="dashboard-header">
        <h2>Quick Actions</h2>
        <button onClick={loadDashboardData} disabled={loading} className="refresh-btn">
          🔄 {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <div className="quick-actions">
        <div className="actions-grid">
          {quickActions.filter(action => !action.module || modules.has(action.module)).map(action => (
            <Link
              key={action.path}
              to={action.path}
              className="action-card"
            >
              <div className="action-icon-bg" style={{ background: `linear-gradient(135deg, ${action.color}, ${action.color}dd)` }}>
                <span className="action-icon">{action.icon}</span>
              </div>
              <div className="action-content">
                <span className="action-label">{action.label}</span>
                <span className="action-arrow">→</span>
              </div>
            </Link>
          ))}
        </div>
      </div>

      <div className="recent-tickets">
        <div className="section-header">
          <h2>Recent Tickets</h2>
          <Link to="/tickets" className="view-all-link">View All →</Link>
        </div>
        {loading ? (
          <div className="loading">Loading tickets...</div>
        ) : recentTickets.length === 0 ? (
          <div className="empty-state">No tickets yet today</div>
        ) : (
          <div className="tickets-table">
            <table>
              <thead>
                <tr>
                  <th>Ticket #</th>
                  <th>Service</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Agent</th>
                  <th>Queue Time</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {recentTickets.map(ticket => {
                  const statusLabels = {
                    [-1]: 'Draft',
                    0: 'New',
                    1: 'Assigned',
                    2: 'Hold',
                    3: 'Transferred',
                    4: 'Closed',
                    5: 'Cancelled'
                  };
                  const createdTime = new Date(ticket.createdAt);
                  const now = new Date();
                  const diffMinutes = Math.floor((now - createdTime) / 60000);
                  const queueTime = diffMinutes < 1 ? 'Just now' : diffMinutes < 60 ? `${diffMinutes}m ago` : `${Math.floor(diffMinutes / 60)}h ago`;

                  return (
                    <tr key={ticket.id} className={`ticket-row status-${ticket.statusID}`}>
                      <td className="ticket-number">
                        <span className="number-badge">{ticketLabel(ticket) || ticket.ticketNumber}</span>
                      </td>
                      <td className="service-cell">
                        <span className="service-name">{ticket.serviceID}</span>
                      </td>
                      <td className="priority-cell">
                        <span className={`priority-badge priority-${ticket.priorityServiceCodeList ? 'high' : 'normal'}`}>
                          {ticket.priorityServiceCodeList ? '🔴 High' : '🟡 Normal'}
                        </span>
                      </td>
                      <td className="status-cell">
                        <span className={`status-badge status-${ticket.statusID}`}>
                          {statusLabels[ticket.statusID] || 'Unknown'}
                        </span>
                      </td>
                      <td className="agent-cell">
                        <span className="agent-name">{ticket.agentID ? `Agent #${ticket.agentID}` : '-'}</span>
                      </td>
                      <td className="time-cell">
                        <span className="queue-time">{queueTime}</span>
                      </td>
                      <td className="details-cell">
                        <Link to={`/tickets/${ticket.id}`} className="view-details-btn" title="View full details">
                          View →
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>



      {/* SLA Dashboard */}
      <SLADashboard />

      <div className="service-analytics">
        <div className="analytics-row">
          <div className="analytics-card">
            <div className="section-header">
              <h2>🔥 Top 5 Demanded Services</h2>
            </div>
            {loading ? (
              <div className="loading">Loading...</div>
            ) : topDemanded.length === 0 ? (
              <div className="empty-state">No service data yet</div>
            ) : (
              <div className="service-list">
                {topDemanded.map((service, index) => (
                  <div key={service.serviceID} className="service-item">
                    <span className="rank">#{index + 1}</span>
                    <div className="service-info">
                      <span className="service-name">{service.serviceName}</span>
                      <span className="service-meta">Service ID: {service.serviceID}</span>
                    </div>
                    <span className="service-count">{service.count} tickets</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="analytics-card">
            <div className="section-header">
              <h2>⏱️ Top 5 Time-Consuming Services</h2>
            </div>
            {loading ? (
              <div className="loading">Loading...</div>
            ) : topTimeConsuming.length === 0 ? (
              <div className="empty-state">No time data yet</div>
            ) : (
              <div className="service-list">
                {topTimeConsuming.map((service, index) => (
                  <div key={service.serviceID} className="service-item">
                    <span className="rank">#{index + 1}</span>
                    <div className="service-info">
                      <span className="service-name">{service.serviceName}</span>
                      <span className="service-meta">Service ID: {service.serviceID}</span>
                    </div>
                    <span className="service-time">{service.avgTime}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
