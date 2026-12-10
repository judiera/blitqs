import React, { useEffect, useState } from 'react';
import api from '../../api';
import { useNavigate } from 'react-router-dom';
import './TicketsList.css';
import { TICKET_STATUSES, statusLabel, statusColor } from './ticketStatus';
import { ticketLabel } from '../../utils/ticketLabel';

const TicketsList = () => {
  const navigate = useNavigate();
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [agents, setAgents] = useState([]);
  const [services, setServices] = useState([]);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 50, totalPages: 0 });

  // Search filters
  const [filters, setFilters] = useState({
    startDate: new Date().toISOString().split('T')[0], // Today
    endDate: new Date().toISOString().split('T')[0],   // Today
    agentID: '',
    serviceID: '',
    statusID: ''
  });

  useEffect(() => {
    loadAgents();
    loadServices();
    handleSearch(); // Load today's tickets on mount
  }, []);

  const handleSearch = async (page = 1) => {
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({
        page: page.toString(),
        limit: pagination.limit.toString()
      });

      if (filters.startDate) params.append('startDate', filters.startDate);
      if (filters.endDate) params.append('endDate', filters.endDate);
      if (filters.agentID) params.append('agentID', filters.agentID);
      if (filters.serviceID) params.append('serviceID', filters.serviceID);
      if (filters.statusID !== '') params.append('statusID', filters.statusID);

      const res = await api.get(`/tickets/list?${params.toString()}`);
      setTickets(res.data.tickets || []);
      setPagination(res.data.pagination || { total: 0, page: 1, limit: 50, totalPages: 0 });
    } catch (err) {
      console.error('Failed to load tickets:', err);
      setError('Failed to load tickets');
    } finally {
      setLoading(false);
    }
  };

  const loadAgents = async () => {
    try {
      const res = await api.get('/agents');
      setAgents(res.data || []);
    } catch (err) {
      console.error('Failed to load agents:', err);
    }
  };

  const loadServices = async () => {
    try {
      const res = await api.get('/services');
      setServices(res.data || []);
    } catch (err) {
      console.error('Failed to load services:', err);
    }
  };

  const handleFilterChange = (field, value) => {
    setFilters(prev => ({ ...prev, [field]: value }));
  };

  const getStatusLabel = statusLabel;
  const getStatusColor = statusColor;

  const getAgentName = (agentID) => {
    const agent = agents.find(a => a.agentID === agentID);
    return agent ? agent.agentName : '-';
  };

  const getServiceName = (serviceID) => {
    const service = services.find(s => s.serviceCode === serviceID);
    return service ? service.description : serviceID;
  };

  const handleCallTicket = async (ticketID) => {
    try {
      await api.put('/tickets/call', { ticketID, screenId: 0 });
      await handleSearch(pagination.page);
    } catch (err) {
      console.error('Failed to call ticket:', err);
      alert('Failed to call ticket');
    }
  };

  const handleChangeStatus = async (ticketID, newStatus) => {
    try {
      await api.put('/tickets/changeStatus', { ticketID, newStatusID: newStatus });
      await handleSearch(pagination.page);
      setShowModal(false);
      setSelectedTicket(null);
    } catch (err) {
      console.error('Failed to change status:', err);
      alert('Failed to change status');
    }
  };

  const handleRequeue = async (ticketID) => {
    try {
      await api.put('/tickets/requeue', { ticketID });
      await handleSearch(pagination.page);
    } catch (err) {
      console.error('Failed to requeue ticket:', err);
      alert('Failed to requeue ticket');
    }
  };

  const openTicketDetails = (ticket) => {
    setSelectedTicket(ticket);
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setSelectedTicket(null);
  };

  if (loading && tickets.length === 0) {
    return <div className="tickets-loading">Loading tickets...</div>;
  }

  return (
    <div className="page tickets-list-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Tickets Management</h1>
          <p className="page-subtitle">Monitor and manage all customer queue tickets</p>
        </div>
        <div className="page-actions">
          <button onClick={() => handleSearch(1)} className="btn btn-outline" disabled={loading}>
            ↻ {loading ? 'Refreshing...' : 'Refresh Results'}
          </button>
        </div>
      </div>

      <div className="card filters-section" style={{ padding: 'var(--spacing-lg)' }}>
        <div className="filters-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 'var(--spacing-md)' }}>
          <div className="form-group">
            <label className="form-label">Start Date</label>
            <input
              type="date"
              className="form-input"
              value={filters.startDate}
              onChange={(e) => handleFilterChange('startDate', e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">End Date</label>
            <input
              type="date"
              className="form-input"
              value={filters.endDate}
              onChange={(e) => handleFilterChange('endDate', e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Agent</label>
            <select className="form-select" value={filters.agentID} onChange={(e) => handleFilterChange('agentID', e.target.value)}>
              <option value="">All Agents</option>
              {agents.map(a => (
                <option key={a.agentID} value={a.agentID}>{a.agentName}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Service</label>
            <select className="form-select" value={filters.serviceID} onChange={(e) => handleFilterChange('serviceID', e.target.value)}>
              <option value="">All Services</option>
              {services.map(s => (
                <option key={s.serviceCode} value={s.serviceCode}>
                  {s.title_fr || s.title_mg || s.title_en || s.description || `Service ${s.serviceCode}`}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Status</label>
            <select className="form-select" value={filters.statusID} onChange={(e) => handleFilterChange('statusID', e.target.value)}>
              <option value="">All Status</option>
              {Object.entries(TICKET_STATUSES).map(([id, s]) => (
                <option key={id} value={id}>{s.label}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="filter-stats" style={{ marginTop: 'var(--spacing-md)', fontSize: 'var(--font-size-xs)', color: 'var(--text-tertiary)' }}>
          <span>Showing {tickets.length} of {pagination.total} tickets (Page {pagination.page} of {pagination.totalPages})</span>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}

      <div className="tickets-table-container">
        <table className="tickets-table">
          <thead>
            <tr>
              <th>Ticket #</th>
              <th>Service</th>
              <th>Status</th>
              <th>Agent</th>
              <th>Created</th>
              <th>Updated</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {tickets.length === 0 ? (
              <tr>
                <td colSpan="7" className="no-tickets">No tickets found</td>
              </tr>
            ) : (
              tickets.map(ticket => (
                <tr key={ticket.id} onClick={() => openTicketDetails(ticket)}>
                  <td className="ticket-number">{ticketLabel(ticket)}</td>
                  <td>{getServiceName(ticket.serviceID)}</td>
                  <td>
                    <span
                      className="status-badge"
                      style={{ backgroundColor: getStatusColor(ticket.statusID) }}
                    >
                      {getStatusLabel(ticket.statusID)}
                    </span>
                  </td>
                  <td>{getAgentName(ticket.agentID)}</td>
                  <td>{new Date(ticket.createdAt).toLocaleString()}</td>
                  <td>{new Date(ticket.updatedAt).toLocaleString()}</td>
                  <td className="actions-cell" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="action-btn"
                      onClick={() => navigate(`/tickets/${ticket.id}`)}
                      title="Full details"
                    >
                      🔎
                    </button>
                    {ticket.statusID === 1 && (
                      <button
                        className="action-btn call-btn"
                        onClick={() => handleCallTicket(ticket.id)}
                        title="Call Ticket"
                      >
                        📢
                      </button>
                    )}
                    {(ticket.statusID === 2 || ticket.statusID === 3) && (
                      <button
                        className="action-btn requeue-btn"
                        onClick={() => handleRequeue(ticket.id)}
                        title="Requeue"
                      >
                        ↩️
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pagination.totalPages > 1 && (
        <div className="pagination">
          <button
            onClick={() => handleSearch(pagination.page - 1)}
            disabled={pagination.page === 1 || loading}
            className="page-btn"
          >
            ← Previous
          </button>
          <span className="page-info">
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <button
            onClick={() => handleSearch(pagination.page + 1)}
            disabled={pagination.page >= pagination.totalPages || loading}
            className="page-btn"
          >
            Next →
          </button>
        </div>
      )}

      {showModal && selectedTicket && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Ticket #{ticketLabel(selectedTicket)}</h2>
              <button className="btn btn-sm btn-primary" style={{ marginLeft: 'auto', marginRight: 'var(--spacing-sm)' }} onClick={() => navigate(`/tickets/${selectedTicket.id}`)}>
                Full details
              </button>
              <button className="close-btn" onClick={closeModal}>×</button>
            </div>
            <div className="modal-body">
              <div className="detail-row">
                <strong>Service:</strong>
                <span>{getServiceName(selectedTicket.serviceID)}</span>
              </div>
              <div className="detail-row">
                <strong>Status:</strong>
                <span
                  className="status-badge"
                  style={{ backgroundColor: getStatusColor(selectedTicket.statusID) }}
                >
                  {getStatusLabel(selectedTicket.statusID)}
                </span>
              </div>
              <div className="detail-row">
                <strong>Agent:</strong>
                <span>{getAgentName(selectedTicket.agentID)}</span>
              </div>
              <div className="detail-row">
                <strong>Created:</strong>
                <span>{new Date(selectedTicket.createdAt).toLocaleString()}</span>
              </div>
              <div className="detail-row">
                <strong>Updated:</strong>
                <span>{new Date(selectedTicket.updatedAt).toLocaleString()}</span>
              </div>
              <div className="detail-row">
                <strong>Screen ID:</strong>
                <span>{selectedTicket.screenId || '-'}</span>
              </div>
              <div className="detail-row">
                <strong>Showing Label:</strong>
                <span>{selectedTicket.showingLabel || '-'}</span>
              </div>
            </div>
            <div className="modal-actions">
              <h3>Change Status:</h3>
              <div className="status-buttons">
                <button
                  className="status-change-btn"
                  onClick={() => handleChangeStatus(selectedTicket.id, 1)}
                  disabled={selectedTicket.statusID === 1}
                >
                  Set to Assigned
                </button>
                <button
                  className="status-change-btn"
                  onClick={() => handleChangeStatus(selectedTicket.id, 2)}
                  disabled={selectedTicket.statusID === 2}
                >
                  Set to On Hold
                </button>
                <button
                  className="status-change-btn"
                  onClick={() => handleChangeStatus(selectedTicket.id, 3)}
                  disabled={selectedTicket.statusID === 3}
                >
                  Set to Transferred
                </button>
                <button
                  className="status-change-btn close-status"
                  onClick={() => handleChangeStatus(selectedTicket.id, 4)}
                  disabled={selectedTicket.statusID === 4}
                >
                  Close Ticket
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TicketsList;
