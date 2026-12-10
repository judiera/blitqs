// Ticket status codes: same as the backend (routes/tickets.js TICKET_STATUS) and AgentCaller.
// badge: shared .badge-* class from App.css; color: for places that need a raw color.
export const TICKET_STATUSES = {
  0: { label: 'New', badge: 'badge-info', color: '#3498db' },
  1: { label: 'Assigned', badge: 'badge-warning', color: '#f39c12' },
  2: { label: 'On Hold', badge: 'badge-gray', color: '#95a5a6' },
  3: { label: 'Transferred', badge: 'badge-secondary', color: '#8e44ad' },
  4: { label: 'Closed', badge: 'badge-success', color: '#2ecc71' },
  5: { label: 'Cancelled', badge: 'badge-danger', color: '#e74c3c' }
};

export const statusLabel = (statusID) => TICKET_STATUSES[statusID]?.label || 'Unknown';
export const statusColor = (statusID) => TICKET_STATUSES[statusID]?.color || '#95a5a6';
export const statusBadge = (statusID) => TICKET_STATUSES[statusID]?.badge || 'badge-gray';
