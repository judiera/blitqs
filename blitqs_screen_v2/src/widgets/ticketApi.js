import api from '../utils/api';

export const fetchAssignedTickets = async (screenId) => {
  try {
    const params = { limit: 50 };
    if (screenId !== undefined && screenId !== null && screenId !== '') {
      params.screenId = screenId;
    }
    console.log('[ticketApi] Calling GET /display/tickets/assigned with params:', params);
    const res = await api.get('/display/tickets/assigned', {
      params,
    });
    console.log('[ticketApi] Response received:', res.data);
    const tickets = res.data && Array.isArray(res.data.tickets) ? res.data.tickets : [];
    console.log('[ticketApi] Returning', tickets.length, 'tickets');
    return tickets;
  } catch (error) {
    console.error('[ticketApi] Error:', error.message || error);
    if (error.response) {
      console.error('[ticketApi] Response status:', error.response.status);
      console.error('[ticketApi] Response data:', error.response.data);
    }
    throw error;
  }
};
