import React, { useEffect, useMemo, useRef, useState } from 'react';
import api, { decodeToken, getToken, setAuthToken } from '../../api';
import { screensLabel } from '../../components/ScreenPicker';
import { useNavigate } from 'react-router-dom';
import './AgentCaller.css';
import { ticketLabel } from '../../utils/ticketLabel';
import appBuild from '../../appBuild';
import { useAgentCallerExtension } from '../../modules';

const AgentCaller = () => {
  const navigate = useNavigate();
  const [agent, setAgent] = useState(null);
  const [currentTicket, setCurrentTicket] = useState(null);
  const [counts, setCounts] = useState(null);
  const [services, setServices] = useState([]);
  const [wrapUpCodes, setWrapUpCodes] = useState([]);
  const [agents, setAgents] = useState([]);
  const [counters, setCounters] = useState([]);
  const [changingCounter, setChangingCounter] = useState(false);
  const [showCounterPicker, setShowCounterPicker] = useState(false);
  // BlitQS Pro additions (agent presence: status, banners, wake-up); nothing in Community
  const extension = useAgentCallerExtension({
    onCallNext: () => handleGetNextTicket(),
    onError: (message) => setError(message),
    onTaken: () => { if (agent) { fetchCounts(agent); fetchQueueTickets(agent); } },
  });

  // Active counters, with the agents currently working at each
  const fetchCounters = async () => {
    try {
      const res = await api.get('/counters', { params: { active: 1 } });
      setCounters(res.data || []);
    } catch (err) {
      console.error('Failed to fetch counters:', err.response?.data || err.message);
    }
  };

  const hasCounter = (a) => !!a && (a.counterID != null || (a.agentCounter && a.agentCounter !== 'none'));

  // The agent chooses the counter they work at (null = leave the counter)
  const chooseCounter = async (counter) => {
    if (!agent) return;
    setChangingCounter(true);
    try {
      const agentID = agent.agentID || agent.agentId || agent.id;
      const res = await api.put(`/agents/${agentID}/counter`, { counterID: counter ? counter.id : null });
      const { agentCounter, counterID, screenID, sharedWith } = res.data || {};
      setAgent(prev => ({ ...prev, agentCounter, counterID, screenID: screenID ?? prev?.screenID }));
      setShowCounterPicker(false);
      if (counter) {
        const shared = (sharedWith || []).map(a => a.agentName).join(', ');
        showMessage(`You are now at ${agentCounter}${shared ? ` (shared with ${shared})` : ''}`);
      } else {
        showMessage('You left your counter. Choose one to call tickets.');
      }
      fetchCounters();
    } catch (err) {
      console.error('Failed to change counter:', err.response?.data || err.message);
      showMessage(err?.response?.data?.error || 'Failed to change counter', true);
    } finally {
      setChangingCounter(false);
    }
  };

  const myCounter = counters.find(c => agent && c.id === agent.counterID) || null;

  // Counters this agent may work at (allowedCounters: null = all)
  const allowedIds = Array.isArray(agent?.allowedCounters) ? agent.allowedCounters : null;
  const myCounters = useMemo(
    () => (allowedIds ? counters.filter(c => allowedIds.includes(c.id)) : counters),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [counters, JSON.stringify(allowedIds)],
  );

  // Only one counter allowed: sit there without asking
  const autoPicked = useRef(false);
  useEffect(() => {
    if (autoPicked.current || !agent || hasCounter(agent) || !allowedIds || allowedIds.length !== 1) return;
    if (myCounters.length === 1) {
      autoPicked.current = true;
      chooseCounter(myCounters[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent, myCounters]);
  const [holdTickets, setHoldTickets] = useState([]);
  const [transferredTickets, setTransferredTickets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);
  const [selectedWrapUpCode, setSelectedWrapUpCode] = useState('');
  const [selectedWrapUpCodes, setSelectedWrapUpCodes] = useState([]); // Multiple wrap-up codes
  const [notes, setNotes] = useState('');
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [selectedTransferAgent, setSelectedTransferAgent] = useState('');
  // Transfer: to one agent, or to a service's queue (urgent = head of the queue,
  // returnToMe = the customer comes back to me afterwards, e.g. after paying at the cash desk)
  const [transferMode, setTransferMode] = useState('service');
  const [transferService, setTransferService] = useState('');
  const [transferUrgent, setTransferUrgent] = useState(false);
  const [transferReturn, setTransferReturn] = useState(false);
  const [showHoldTickets, setShowHoldTickets] = useState(false);
  const [showTransferredTickets, setShowTransferredTickets] = useState(false);
  const [showRequeueModal, setShowRequeueModal] = useState(false);
  const [requeueService, setRequeueService] = useState('');
  const [ticketFilter, setTicketFilter] = useState('priority'); // 'priority' | 'all'
  const [queueTickets, setQueueTickets] = useState([]);
  const [showQueueModal, setShowQueueModal] = useState(false);
  
  // Broadcast messaging state
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [messageSending, setMessageSending] = useState(false);
  const [messageError, setMessageError] = useState(null);
  const [showMessaging, setShowMessaging] = useState(false);
  const [autoCallOnAssign, setAutoCallOnAssign] = useState(() => {
    const stored = localStorage.getItem('agentAutoCallOnAssign');
    return stored === 'true';
  });

  // Ticket status constants
  const TICKET_STATUS = {
    DRAFT: -1,
    NEW: 0,
    ASSIGNED: 1,
    HOLD: 2,
    TRANSFERRED: 3,
    CLOSED: 4,
    CANCELLED: 5
  };

  useEffect(() => {
    const token = getToken();
    if (!token) {
      window.location.assign('/login?next=%2Fagent%2Fcaller');
      return;
    }
    setAuthToken(token);
    const payload = decodeToken(token);
    setAgent(payload || null);

    if (!payload) {
      console.error('Failed to decode token payload');
      setError('Invalid token. Please log in again.');
      return;
    }
    
    // Load initial data
    fetchAssignedTicket(payload);
    fetchCounts(payload);
    fetchServices();
    fetchWrapUpCodes();
    fetchAgents();
    fetchHoldTickets(payload);
    fetchTransferredTickets(payload);
    fetchQueueTickets(payload);
    fetchCounters();
    // The token may be older than the last counter change: read the agent from the server
    fetchAgentInfo(payload, true);
    
    // Load cached messages from localStorage
    const cached = localStorage.getItem('agentMessages');
    if (cached) {
      try {
        setMessages(JSON.parse(cached));
      } catch (e) {
        console.error('Failed to parse cached messages:', e);
      }
    }
    loadMessages();
    
    // Set up auto-refresh for counts, queue, and messages
    const interval = setInterval(() => {
      fetchCounts(payload);
      fetchQueueTickets(payload);
      loadMessages();
    }, 30000); // Refresh every 30 seconds
    
    return () => clearInterval(interval);
    // eslint-disable-next-line
  }, []);

  useEffect(() => {
    localStorage.setItem('agentAutoCallOnAssign', autoCallOnAssign ? 'true' : 'false');
  }, [autoCallOnAssign]);

  // The screen choice moved to the counter (Administration › Counters): forget the old setting
  useEffect(() => { localStorage.removeItem('agentSelectedScreenId'); }, []);

  const fetchAgentInfo = async (payload, openPickerIfNone = false) => {
    if (!payload) return;
    try {
      const res = await api.get('/agents/me');
      const agentData = { ...payload, ...res.data };
      setAgent(agentData);
      if (openPickerIfNone && !hasCounter(agentData)) setShowCounterPicker(true);
      // Synchronise le bouton avec la valeur en base
      setTicketFilter(agentData.treatPriorityAsRegular === 'yes' ? 'all' : 'priority');
    } catch (err) {
      console.error('Failed to fetch agent info:', err);
    }
  };

  const fetchAssignedTicket = async (payload) => {
    if (!payload) {
      console.error('fetchAssignedTicket: No payload provided');
      return;
    }
    try {
      const agentID = payload.agentID || payload.agentId || payload.id;
      console.log('Fetching assigned ticket for agentID:', agentID);
      // Query only ASSIGNED tickets for this agent instead of loading all 1000
      const res = await api.get('/tickets/list', { params: { agentID, statusID: TICKET_STATUS.ASSIGNED, limit: 1 } });
      const assigned = res.data?.tickets?.[0] || null;
      console.log('Found assigned ticket:', assigned);
      setCurrentTicket(assigned);
      
      // Reset wrap-up codes when new ticket is loaded
      setSelectedWrapUpCodes([]);
      
      // Fetch already-attached wrap-up codes for this ticket
      if (assigned?.id) {
        await fetchAttachedWrapUpCodes(assigned.id);
      }
    } catch (err) {
      console.error('Failed to fetch assigned ticket:', err.response?.data || err.message);
    }
  };

  const fetchAttachedWrapUpCodes = async (ticketID) => {
    try {
      const res = await api.get(`/tickets/${ticketID}/wrapupcodes`);
      const attachedCodes = res.data || [];
      // Set selectedWrapUpCodes to show which codes are already attached
      const attachedCodeIds = attachedCodes.map(code => code.id);
      setSelectedWrapUpCodes(attachedCodeIds);
      console.log('Attached wrap-up codes:', attachedCodeIds);
    } catch (err) {
      console.warn('Failed to fetch attached wrap-up codes:', err.response?.data || err.message);
      // Don't show error to user, just reset codes
      setSelectedWrapUpCodes([]);
    }
  };

  const fetchCounts = async (payload) => {
    if (!payload) {
      console.error('fetchCounts: No payload provided');
      return;
    }
    try {
      const agentID = payload.agentID || payload.agentId || payload.id;
      console.log('Fetching counts for agentID:', agentID);
      const res = await api.get(`/tickets/ticketCounts/${agentID}`);
      console.log('Counts response:', res.data);
      setCounts(res.data);
    } catch (err) {
      console.error('Failed to fetch counts:', err.response?.data || err.message);
      setError(`Failed to load queue statistics: ${err.response?.data?.error || err.message}`);
    }
  };

  const fetchServices = async () => {
    try {
      const res = await api.get('/services');
      console.log('Services loaded:', res.data?.length);
      setServices(res.data || []);
    } catch (err) {
      console.error('Failed to fetch services:', err.response?.data || err.message);
    }
  };

  const fetchWrapUpCodes = async () => {
    try {
      const res = await api.get('/wrapUpCodes');
      console.log('Wrap-up codes loaded:', res.data?.length);
      // Disabled codes (Wrap-up Codes page) are no longer offered
      setWrapUpCodes((res.data || []).filter(c => c.isActive !== false));
    } catch (err) {
      console.error('Failed to fetch wrap-up codes:', err.response?.data || err.message);
    }
  };

  const fetchAgents = async () => {
    try {
      const res = await api.get('/agents');
      console.log('Agents loaded:', res.data?.length);
      setAgents(res.data || []);
    } catch (err) {
      console.error('Failed to fetch agents:', err.response?.data || err.message);
    }
  };

  const fetchHoldTickets = async (payload) => {
    if (!payload) return;
    try {
      const agentID = payload.agentID || payload.agentId || payload.id;
      // Query only HOLD status tickets for this agent
      const res = await api.get('/tickets/list', { params: { agentID, statusID: TICKET_STATUS.HOLD, limit: 100 } });
      setHoldTickets(res.data?.tickets || []);
    } catch (err) {
      console.error('Failed to fetch hold tickets:', err);
    }
  };

  const fetchTransferredTickets = async (payload) => {
    if (!payload) return;
    try {
      const agentID = payload.agentID || payload.agentId || payload.id;
      // Query only TRANSFERRED status tickets for this agent
      const res = await api.get('/tickets/list', { params: { agentID, statusID: TICKET_STATUS.TRANSFERRED, limit: 100 } });
      setTransferredTickets(res.data?.tickets || []);
    } catch (err) {
      console.error('Failed to fetch transferred tickets:', err);
    }
  };

  const fetchQueueTickets = async (payload) => {
    if (!payload) return;
    try {
      const agentID = payload.agentID || payload.agentId || payload.id;
      console.log('Fetching queue tickets for agentID:', agentID);
      const res = await api.get(`/tickets/queue/${agentID}`);
      console.log('Queue tickets response:', res.data);
      setQueueTickets(res.data?.tickets || []);
    } catch (err) {
      console.error('Failed to fetch queue tickets:', err.response?.data || err.message);
    }
  };

  const loadMessages = async () => {
    try {
      const res = await api.get('/messages/inbox');
      const msgs = res.data?.messages || [];
      setMessages(msgs);
      // Save to localStorage
      localStorage.setItem('agentMessages', JSON.stringify(msgs));
    } catch (err) {
      console.error('Failed to load messages:', err);
    }
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!messageText.trim()) {
      setMessageError('Please enter a message');
      return;
    }

    try {
      setMessageSending(true);
      setMessageError(null);
      await api.post('/messages/broadcast', { message: messageText });
      setMessageText('');
      showMessage('Message broadcasted to all agents!');
      loadMessages(); // Reload to see own message
    } catch (err) {
      console.error('Failed to broadcast message:', err);
      setMessageError(err.response?.data?.error || 'Failed to broadcast message');
    } finally {
      setMessageSending(false);
    }
  };

  const handleDeleteMessage = async (msgId) => {
    try {
      await api.delete(`/messages/${msgId}`);
      const updated = messages.filter(m => m.id !== msgId);
      setMessages(updated);
      localStorage.setItem('agentMessages', JSON.stringify(updated));
      showMessage('Message deleted');
    } catch (err) {
      console.error('Failed to delete message:', err);
    }
  };

  const getServiceName = (serviceID) => {
    const service = services.find(s => s.serviceCode === serviceID);
    return service ? (service.description || service.title_en || 'Unknown Service') : `Service ${serviceID}`;
  };

  const showMessage = (message, isError = false) => {
    if (isError) {
      setError(message);
      setSuccessMessage(null);
    } else {
      setSuccessMessage(message);
      setError(null);
    }
    
    setTimeout(() => {
      setError(null);
      setSuccessMessage(null);
    }, 5000);
  };

  const handleGetNextTicket = async (treatPriorityAsRegular = false) => {
    if (!agent) return;
    
    try {
      setLoading(true);
      setError(null);
      const agentID = agent.agentID || agent.agentId || agent.id;
      
      // Nouvelle logique de filtre
      let treatPriority = treatPriorityAsRegular;
      if (ticketFilter === 'all') {
        treatPriority = true; // Tout traité comme régulier
      } else {
        treatPriority = false; // Priorité normale
      }
      
      const res = await api.post('/tickets/ticketForMe', { 
        agentID, 
        treatPriorityAsRegular: treatPriority ? 'yes' : 'no' 
      });
      
      const { ticket, breachSuggestion } = res.data || {};
      if (!ticket) {
        showMessage('No available tickets in queue', true);
        setLoading(false);
        return;
      }

      setCurrentTicket(ticket);
      setNotes('');
      setSelectedWrapUpCode('');
      if (breachSuggestion) {
        showMessage(`${breachSuggestion.message}. Assigned ticket #${ticketLabel(ticket)}.`);
      } else {
        showMessage('Ticket assigned successfully!');
      }
      if (autoCallOnAssign) {
        await handleCallTicket(ticket, true);
      }
      fetchCounts(agent);
    } catch (err) {
      console.error('Failed to get next ticket:', err);
      const errorMsg = err?.response?.data?.error || 'No available tickets in queue';
      showMessage(errorMsg, true);
      if (/no counter/i.test(errorMsg)) setShowCounterPicker(true);
    } finally {
      setLoading(false);
    }
  };

  const handleCallTicket = async (ticketOverride = null, autoTriggered = false) => {
    const ticketToCall = ticketOverride || currentTicket;

    if (!ticketToCall) {
      showMessage('No ticket to call', true);
      return;
    }
    
    try {
      setLoading(true);
      const ticketID = ticketToCall.id;
      
      if (!ticketID) {
        showMessage('Invalid ticket ID', true);
        return;
      }
      
      // Shown on the screens of the agent's counter (set by the backend)
      const res = await api.put('/tickets/call', { ticketID });
      
      if (res.data) {
        setCurrentTicket(res.data);
        showMessage(autoTriggered ? 'Ticket auto-called on display screen!' : 'Ticket called on display screen!');
      }
    } catch (err) {
      console.error('Failed to call ticket:', err);
      showMessage(err?.response?.data?.error || 'Failed to call ticket on display', true);
    } finally {
      setLoading(false);
    }
  };

  // The Notes field becomes a ticket comment (shown on the admin ticket page)
  const saveNotes = async (ticketID) => {
    if (!notes.trim()) return;
    try {
      await api.post(`/tickets/${ticketID}/comments`, { text: notes });
      setNotes('');
    } catch (err) {
      console.warn('Failed to save notes:', err.response?.data || err.message);
    }
  };

  const handleChangeStatus = async (newStatusID) => {
    if (!currentTicket) {
      showMessage('No ticket selected', true);
      return;
    }
    
    const ticketID = currentTicket.id;
    if (!ticketID) {
      showMessage('Invalid ticket ID', true);
      return;
    }
    
    try {
      setLoading(true);
      await saveNotes(ticketID);

      // If closing ticket and wrap-up codes are selected, attach them first
      if (newStatusID === TICKET_STATUS.CLOSED && selectedWrapUpCodes.length > 0) {
        try {
          await api.post(`/tickets/${ticketID}/wrapupcodes`, {
            wrapUpCodeIDs: selectedWrapUpCodes
          });
          console.log('Wrap-up codes attached successfully');
        } catch (err) {
          console.warn('Failed to attach wrap-up codes:', err.response?.data || err.message);
          // Continue with ticket closure even if wrap-up codes attachment fails
        }
      }
      
      const res = await api.put('/tickets/changeStatus', { 
        ticketID, 
        newStatusID 
      });
      
      const statusNames = {
        [TICKET_STATUS.HOLD]: 'put on hold',
        [TICKET_STATUS.CLOSED]: 'closed',
        [TICKET_STATUS.CANCELLED]: 'cancelled'
      };
      
      showMessage(`Ticket ${statusNames[newStatusID] || 'updated'} successfully!`);
      
      // Reset form if closing or cancelling
      if (newStatusID === TICKET_STATUS.CLOSED || newStatusID === TICKET_STATUS.CANCELLED) {
        setNotes('');
        setSelectedWrapUpCode('');
        setSelectedWrapUpCodes([]);
        setCurrentTicket(null); // Clear current ticket to show "Call Next Ticket" button
      } else {
        // Update current ticket state with response for other status changes
        if (res.data) {
          setCurrentTicket(res.data);
        }
      }
      
      fetchCounts(agent);
    } catch (err) {
      console.error('Failed to update ticket status:', err);
      showMessage(err?.response?.data?.error || 'Failed to update ticket status', true);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenRequeueModal = () => {
    if (!currentTicket) return;
    setRequeueService(currentTicket.serviceID.toString());
    setShowRequeueModal(true);
  };

  const handleRequeue = async () => {
    if (!currentTicket) {
      showMessage('No ticket selected', true);
      return;
    }
    
    const ticketID = currentTicket.id;
    if (!ticketID) {
      showMessage('Invalid ticket ID', true);
      return;
    }
    
    try {
      setLoading(true);
      
      // If service was changed, update the ticket's service first
      if (requeueService && parseInt(requeueService) !== currentTicket.serviceID) {
        await api.put(`/tickets/${ticketID}`, { 
          serviceID: parseInt(requeueService) 
        });
        showMessage(`Service changed to ${getServiceName(parseInt(requeueService))}`);
      }
      
      // Then requeue the ticket
      await api.put('/tickets/requeue', { ticketID });
      showMessage('Ticket requeued successfully!');
      
      setShowRequeueModal(false);
      setRequeueService('');
      setCurrentTicket(null);
      setNotes('');
      setSelectedWrapUpCode('');
      setSelectedWrapUpCodes([]);
      fetchCounts(agent);
      fetchHoldTickets(agent);
      fetchTransferredTickets(agent);
    } catch (err) {
      console.error('Failed to requeue ticket:', err);
      showMessage(err?.response?.data?.error || 'Failed to requeue ticket', true);
    } finally {
      setLoading(false);
    }
  };

  const handleResumeHoldTicket = async (ticket) => {
    if (!ticket || !ticket.id) {
      showMessage('Invalid ticket', true);
      return;
    }

    try {
      setLoading(true);
      const response = await api.put('/tickets/changeStatus', { 
        ticketID: ticket.id, 
        newStatusID: TICKET_STATUS.ASSIGNED 
      });
      showMessage('Hold ticket resumed successfully!');
      const resumedTicket = response.data.ticket || ticket;
      setCurrentTicket(resumedTicket);
      if (autoCallOnAssign) {
        await handleCallTicket(resumedTicket, true);
      }
      setShowHoldTickets(false);
      fetchHoldTickets(agent);
      fetchCounts(agent);
    } catch (err) {
      console.error('Failed to resume hold ticket:', err);
      showMessage(err?.response?.data?.error || 'Failed to resume hold ticket', true);
    } finally {
      setLoading(false);
    }
  };

  const handleRevokeHoldTicket = async (ticket) => {
    if (!ticket || !ticket.id) {
      showMessage('Invalid ticket', true);
      return;
    }

    if (!window.confirm(`Revoke ticket #${ticketLabel(ticket)}? This will cancel the ticket.`)) {
      return;
    }

    try {
      setLoading(true);
      await api.put('/tickets/changeStatus', { 
        ticketID: ticket.id, 
        newStatusID: TICKET_STATUS.CANCELLED 
      });
      showMessage('Ticket revoked successfully!');
      fetchHoldTickets(agent);
      fetchCounts(agent);
    } catch (err) {
      console.error('Failed to revoke ticket:', err);
      showMessage(err?.response?.data?.error || 'Failed to revoke ticket', true);
    } finally {
      setLoading(false);
    }
  };

  const openTransferModal = () => {
    setTransferMode('service');
    setTransferService('');
    setSelectedTransferAgent('');
    setTransferUrgent(false);
    setTransferReturn(false);
    setShowTransferModal(true);
  };

  const handleTransferTicket = async () => {
    const toAgent = transferMode === 'agent';
    if (!currentTicket?.id || (toAgent ? !selectedTransferAgent : !transferService)) {
      showMessage(toAgent ? 'Please select an agent to transfer to' : 'Please select a service', true);
      return;
    }
    const ticketID = currentTicket.id;
    try {
      setLoading(true);
      await saveNotes(ticketID); // before the transfer: the note is from this agent
      await api.put(`/tickets/${ticketID}/transfer`, toAgent
        ? { toAgentID: Number(selectedTransferAgent) }
        : { toServiceID: Number(transferService), urgent: transferUrgent, returnToMe: transferReturn });

      showMessage(toAgent
        ? 'Ticket transferred successfully!'
        : `Sent to ${getServiceName(Number(transferService))}${transferUrgent ? ' (urgent)' : ''}${transferReturn ? ': it will come back to you' : ''}`);
      setShowTransferModal(false);
      setCurrentTicket(null);
      setNotes('');
      setSelectedWrapUpCode('');
      setSelectedWrapUpCodes([]);
      fetchCounts(agent);
    } catch (err) {
      console.error('Failed to transfer ticket:', err);
      showMessage(err?.response?.data?.error || 'Failed to transfer ticket', true);
    } finally {
      setLoading(false);
    }
  };

  /** The agent who sent this customer here wants them back (e.g. after the payment). */
  const handleReturnTicket = async () => {
    if (!currentTicket?.id) return;
    const ticketID = currentTicket.id;
    const name = agentName(currentTicket.returnAgentID);
    try {
      setLoading(true);
      await saveNotes(ticketID);
      const res = await api.put(`/tickets/${ticketID}/return`);
      showMessage(res.data?.to === 'queue'
        ? `${name} is not connected: the customer heads the queue of ${getServiceName(res.data.ticket?.serviceID)}`
        : `Sent back to ${name}`);
      setCurrentTicket(null);
      setNotes('');
      setSelectedWrapUpCode('');
      setSelectedWrapUpCodes([]);
      fetchCounts(agent);
    } catch (err) {
      console.error('Failed to send the ticket back:', err);
      showMessage(err?.response?.data?.error || 'Failed to send the ticket back', true);
    } finally {
      setLoading(false);
    }
  };

  const agentName = (agentID) => agents.find(a => Number(a.agentID) === Number(agentID))?.agentName || 'the agent';

  const handleAcceptTransferredTicket = async (ticket) => {
    if (!ticket || !ticket.id) {
      showMessage('Invalid ticket', true);
      return;
    }

    try {
      setLoading(true);
      // Takes the ticket at this agent's counter (screens, SLA kept)
      const response = await api.put(`/tickets/${ticket.id}/accept`);
      showMessage('Transferred ticket accepted successfully!');
      const acceptedTicket = response.data || ticket;
      setCurrentTicket(acceptedTicket);
      
      // Reset wrap-up codes and fetch attached codes for this ticket
      setSelectedWrapUpCodes([]);
      await fetchAttachedWrapUpCodes(acceptedTicket.id);
      
      if (autoCallOnAssign) {
        await handleCallTicket(acceptedTicket, true);
      }
      setShowTransferredTickets(false);
      fetchTransferredTickets(agent);
      fetchCounts(agent);
    } catch (err) {
      console.error('Failed to accept transferred ticket:', err);
      showMessage(err?.response?.data?.error || 'Failed to accept transferred ticket', true);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    extension.onLogout?.();
    localStorage.removeItem('token');
    setAuthToken(null);
    // Full reload so App's signed-in state is reset too.
    window.location.assign('/welcome?stay');
  };

  const getStatusBadge = (statusID) => {
    const statusConfig = {
      [TICKET_STATUS.DRAFT]: { label: 'Draft', class: 'draft' },
      [TICKET_STATUS.NEW]: { label: 'New', class: 'new' },
      [TICKET_STATUS.ASSIGNED]: { label: 'Assigned', class: 'assigned' },
      [TICKET_STATUS.HOLD]: { label: 'On Hold', class: 'hold' },
      [TICKET_STATUS.TRANSFERRED]: { label: 'Transferred', class: 'transferred' },
      [TICKET_STATUS.CLOSED]: { label: 'Closed', class: 'closed' },
      [TICKET_STATUS.CANCELLED]: { label: 'Cancelled', class: 'cancelled' }
    };
    
    const config = statusConfig[statusID] || { label: 'Unknown', class: 'unknown' };
    return <span className={`status-badge ${config.class}`}>{config.label}</span>;
  };

  const handleTicketFilterChange = async (filter) => {
    if (!agent) return;
    setTicketFilter(filter);
    try {
      // Met à jour la préférence côté backend
      await api.post('/tickets/ticketForMe', {
        agentID: agent.agentID || agent.agentId || agent.id,
        treatPriorityAsRegular: filter === 'all' ? 'yes' : 'no'
      });
      // Optionnel: recharger agent pour synchroniser
      fetchAgentInfo(agent);
    } catch (err) {
      console.error('Failed to update treatPriorityAsRegular:', err);
    }
  };

  return (
    <div className="agent-caller-page">
      {/* Header */}
      <div className="caller-header">
        <div className="header-left">
          <h1>Agent Ticket Caller</h1>
          <span className="caller-version" title={appBuild.commit ? `commit ${appBuild.commit}` : undefined}>{appBuild.label}</span>
          {agent && (
            <div className="agent-info">
              <span className="agent-name">👤 {agent.agentName || 'Agent'}</span>
              <button
                type="button"
                className={`counter-badge counter-badge-btn ${hasCounter(agent) ? '' : 'is-missing'}`}
                onClick={() => { fetchCounters(); setShowCounterPicker(true); }}
                title="Choose the counter you work at"
              >
                {hasCounter(agent) ? <>Counter: <strong>{agent.agentCounter}</strong></> : 'Choose your counter'}
                <span aria-hidden="true"> ▾</span>
              </button>
              {extension.toolbar}
            </div>
          )}
        </div>
        <div className="header-right">
          {/* Ticket Filter Toggle */}
          <div className="ticket-filter-toggle">
            <span className="filter-label">Ticket Mode:</span>
            <button 
              onClick={() => handleTicketFilterChange('priority')}
              className={`filter-btn ${ticketFilter === 'priority' ? 'active' : ''}`}
              title="Show priority tickets first"
            >
              ⭐ Priority First
            </button>
            <button 
              onClick={() => handleTicketFilterChange('all')}
              className={`filter-btn ${ticketFilter === 'all' ? 'active' : ''}`}
              title="Treat all tickets as regular"
            >
              📋 All as Regular
            </button>
          </div>
          {myCounter && (
            <div className="screen-selector" title="Set by the administrator for your counter (Administration › Counters)">
              <span className="screen-label">Shown on:</span>
              <span className="screen-value">{screensLabel(myCounter.screenID)}</span>
            </div>
          )}
          <div 
            className="autocall-toggle" 
            title="Automatically call newly assigned tickets on the display screen"
          >
            <label className="toggle-switch">
              <input
                type="checkbox"
                checked={autoCallOnAssign}
                onChange={(e) => setAutoCallOnAssign(e.target.checked)}
              />
              <span className="toggle-slider" />
              <span className="toggle-text">Auto-call on assign</span>
            </label>
          </div>
          <button onClick={() => navigate('/')} className="btn-secondary">
            🏠 Dashboard
          </button>
          <button onClick={handleLogout} className="btn-logout">
            🚪 Logout
          </button>
        </div>
      </div>

      {extension.banners}

      {/* Messages */}
      {error && (
        <div className="message-banner error">
          <span>⚠️ {error}</span>
          <button onClick={() => setError(null)}>✕</button>
        </div>
      )}
      {successMessage && (
        <div className="message-banner success">
          <span>✓ {successMessage}</span>
          <button onClick={() => setSuccessMessage(null)}>✕</button>
        </div>
      )}

      <div className="caller-content">
        {/* Left Sidebar with Quick Actions */}
        <aside className="caller-sidebar-left">
          <div className="sidebar-section">
            <h3>My Tickets</h3>
            <button 
              onClick={() => setShowHoldTickets(true)}
              className="sidebar-btn sidebar-btn-warning"
              title="View and manage tickets on hold"
            >
              <span className="btn-icon">⏸</span>
              <span className="btn-label">Hold ({holdTickets.length})</span>
            </button>
            <button 
              onClick={() => setShowTransferredTickets(true)}
              className="sidebar-btn sidebar-btn-info"
              title="View tickets transferred to you"
            >
              <span className="btn-icon">↔️</span>
              <span className="btn-label">Transferred ({transferredTickets.length})</span>
            </button>
            <button 
              onClick={() => setShowQueueModal(true)}
              className="sidebar-btn sidebar-btn-queue"
              title="View all tickets in queue"
            >
              <span className="btn-icon">📋</span>
              <span className="btn-label">Queue ({queueTickets.length})</span>
            </button>
          </div>
        </aside>

        {/* Main ticket area */}
        <main className="caller-main">
          {currentTicket ? (
            <div className="ticket-workspace">
              {/* Ticket Display */}
              <div className="ticket-card">
                <div className="ticket-header">
                  <div>
                    <h2>Ticket #{ticketLabel(currentTicket)}</h2>
                    {getStatusBadge(currentTicket.statusID)}
                  </div>
                  <button 
                    onClick={() => handleCallTicket()}
                    disabled={loading}
                    className="btn-call"
                  >
                    📢 Call on Display
                  </button>
                </div>

                <div className="ticket-details">
                  <div className="detail-row">
                    <span className="detail-label">Service:</span>
                    <span className="detail-value">{getServiceName(currentTicket.serviceID)}</span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Service Code:</span>
                    <span className="detail-value">{currentTicket.serviceID}</span>
                  </div>
                  <div className="detail-row">
                    <span className="detail-label">Created:</span>
                    <span className="detail-value">
                      {new Date(currentTicket.createdAt).toLocaleString()}
                    </span>
                  </div>
                  {currentTicket.counterName && (
                    <div className="detail-row">
                      <span className="detail-label">Counter:</span>
                      <span className="detail-value">{currentTicket.counterName}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Work Area */}
              <div className="work-area">
                <h3>Work on Ticket</h3>
                
                <div className="form-group">
                  <label htmlFor="wrapUpCodes">Wrap-Up Codes (Multiple Selection)</label>
                  <div className="wrapup-selector">
                    {wrapUpCodes.map(code => (
                      <label key={code.id} className="wrapup-checkbox">
                        <input
                          type="checkbox"
                          checked={selectedWrapUpCodes.includes(code.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedWrapUpCodes([...selectedWrapUpCodes, code.id]);
                            } else {
                              setSelectedWrapUpCodes(selectedWrapUpCodes.filter(id => id !== code.id));
                            }
                          }}
                        />
                        <span className="checkbox-label">
                          {code.N1} {code.N2 && code.N2 !== 'NA' ? `- ${code.N2}` : ''} 
                          {code.N3 && code.N3 !== 'NA' ? `- ${code.N3}` : ''}
                        </span>
                      </label>
                    ))}
                  </div>
                  {selectedWrapUpCodes.length > 0 && (
                    <div className="selected-codes">
                      <strong>Selected ({selectedWrapUpCodes.length}):</strong>
                      {selectedWrapUpCodes.map(codeId => {
                        const code = wrapUpCodes.find(c => c.id === codeId);
                        return (
                          <div key={codeId} className="selected-code-badge">
                            {code?.N1}
                            <button
                              type="button"
                              onClick={() => setSelectedWrapUpCodes(selectedWrapUpCodes.filter(id => id !== codeId))}
                              className="remove-code"
                              title="Remove"
                            >
                              ✕
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="form-group">
                  <label htmlFor="notes">Notes (Optional)</label>
                  <textarea
                    id="notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Add any notes about this ticket..."
                    rows="4"
                    className="form-control"
                  />
                </div>

                {/* Action Buttons */}
                <div className="action-buttons">
                  {currentTicket.returnAgentID && Number(currentTicket.returnAgentID) !== Number(agent?.agentID) && (
                    <button
                      onClick={handleReturnTicket}
                      disabled={loading}
                      className="btn-primary"
                      title="This agent asked to get the customer back when you are done"
                    >
                      ↪ Send back to {agentName(currentTicket.returnAgentID)}
                    </button>
                  )}
                  <button 
                    onClick={() => handleChangeStatus(TICKET_STATUS.CLOSED)}
                    disabled={loading}
                    className="btn-success"
                  >
                    ✓ Close Ticket
                  </button>
                  <button 
                    onClick={() => handleChangeStatus(TICKET_STATUS.HOLD)}
                    disabled={loading}
                    className="btn-warning"
                  >
                    ⏸ Put on Hold
                  </button>
                  <button 
                    onClick={openTransferModal}
                    disabled={loading}
                    className="btn-info"
                  >
                    🔄 Transfer
                  </button>
                  <button 
                    onClick={handleOpenRequeueModal}
                    disabled={loading}
                    className="btn-secondary"
                  >
                    ↩ Requeue
                  </button>
                  <button 
                    onClick={() => handleChangeStatus(TICKET_STATUS.CANCELLED)}
                    disabled={loading}
                    className="btn-danger"
                  >
                    ✕ Revoke
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="no-ticket-placeholder">
              <div className="placeholder-content">
                <span className="placeholder-icon">🎫</span>
                <h2>No Active Ticket</h2>
                <p>Click "Get Next Ticket" to start serving customers</p>
                <div className="placeholder-actions">
                  <button 
                    onClick={() => handleGetNextTicket()}
                    disabled={loading}
                    className="btn-primary btn-large"
                  >
                    📥 Get Next Ticket
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>

        {/* Right Sidebar with Stats */}
        <aside className="caller-sidebar-right">
          <div className="stats-table-container">
            <h3>Queue Statistics</h3>
            <table className="stats-table">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>Count</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Open Tickets</td>
                  <td>{counts?.openTicketsCount || 0}</td>
                </tr>
                <tr>
                  <td>Priority Queue</td>
                  <td>{counts?.priorityQueueCount || 0}</td>
                </tr>
                <tr>
                  <td>Regular Queue</td>
                  <td>{counts?.regularQueueCount || 0}</td>
                </tr>
                <tr>
                  <td>On Hold</td>
                  <td>{counts?.holdTicketsCount || 0}</td>
                </tr>
                <tr>
                  <td>Revoked</td>
                  <td>{counts?.revokedTicketsCount || 0}</td>
                </tr>
                <tr>
                  <td>Closed Today</td>
                  <td>{counts?.closedTicketsCount || 0}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Broadcast Messaging Panel */}
          <div className="messaging-panel">
            <div className="messaging-header">
              <h3>📢 Agent Broadcast</h3>
              <button 
                className="toggle-messaging-btn"
                onClick={() => setShowMessaging(!showMessaging)}
                title={showMessaging ? 'Hide messages' : 'Show messages'}
              >
                {showMessaging ? '▼' : '▲'}
              </button>
            </div>
            
            {showMessaging && (
              <>
                <form onSubmit={handleSendMessage} className="broadcast-form">
                  <textarea
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    placeholder="Type broadcast message..."
                    rows="3"
                    className="message-input"
                    disabled={messageSending}
                  />
                  {messageError && <div className="message-error">{messageError}</div>}
                  <button 
                    type="submit" 
                    disabled={messageSending || !messageText.trim()}
                    className="btn-broadcast"
                  >
                    {messageSending ? '📡 Broadcasting...' : '📡 Broadcast'}
                  </button>
                </form>

                <div className="messages-list">
                  <h4>Recent Messages ({messages.length})</h4>
                  {messages.length === 0 ? (
                    <p className="no-messages">No messages yet</p>
                  ) : (
                    <div className="messages-scroll">
                      {messages.slice().reverse().map(msg => (
                        <div key={msg.id} className="message-item">
                          <div className="message-header-row">
                            <strong>{msg.fromAgentName}</strong>
                            <button 
                              onClick={() => handleDeleteMessage(msg.id)}
                              className="delete-msg-btn"
                              title="Delete message"
                            >
                              ✕
                            </button>
                          </div>
                          <div className="message-text">{msg.message}</div>
                          <div className="message-time">
                            {new Date(msg.timestamp).toLocaleString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </aside>
      </div>

      {/* Counter picker */}
      {showCounterPicker && (
        <div className="modal-overlay" onClick={() => hasCounter(agent) && setShowCounterPicker(false)}>
          <div className="modal-content counter-picker" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Where are you working?</h2>
              {hasCounter(agent) && (
                <button className="modal-close" onClick={() => setShowCounterPicker(false)}>✕</button>
              )}
            </div>
            <div className="modal-body">
              <p className="modal-description">
                Choose your counter. Customers will be called to it on the display screen.
              </p>
              {myCounters.length === 0 ? (
                <div className="counter-picker-empty">
                  {allowedIds
                    ? 'None of the counters you are allowed to use is available. Ask an administrator (Agents › your name › Allowed counters).'
                    : 'No counter is available. Ask an administrator to create counters (Administration › Counters).'}
                </div>
              ) : (
                <div className="counter-picker-grid">
                  {myCounters.map(c => {
                    const mine = agent && (agent.counterID === c.id || (agent.counterID == null && agent.agentCounter === c.name));
                    const others = (c.agents || []).filter(a => a.agentID !== agent?.agentID);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className={`counter-option ${mine ? 'is-current' : ''} ${others.length ? 'is-busy' : ''}`}
                        disabled={changingCounter}
                        onClick={() => (mine ? setShowCounterPicker(false) : chooseCounter(c))}
                      >
                        <span className="counter-option-name">{c.name}</span>
                        <span className="counter-option-state">
                          {mine ? 'Your counter' : others.length ? `In use: ${others.map(a => a.agentName).join(', ')}` : 'Free'}
                        </span>
                        <span className="counter-option-screen">{screensLabel(c.screenID)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {hasCounter(agent) && (
              <div className="modal-footer">
                <button className="btn-secondary" disabled={changingCounter} onClick={() => chooseCounter(null)}>
                  Leave my counter
                </button>
                <button className="btn-primary" onClick={() => setShowCounterPicker(false)}>Done</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Requeue Modal */}
      {showRequeueModal && (
        <div className="modal-overlay" onClick={() => setShowRequeueModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Requeue Ticket #{ticketLabel(currentTicket)}</h2>
              <button className="modal-close" onClick={() => setShowRequeueModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <p className="modal-description">
                Customer selected wrong service? You can change the service before requeuing.
              </p>
              <div className="form-group">
                <label htmlFor="requeueService">Service:</label>
                <select
                  id="requeueService"
                  value={requeueService}
                  onChange={(e) => setRequeueService(e.target.value)}
                  className="form-control"
                >
                  <option value="">-- Select a service --</option>
                  {services.map(service => (
                    <option key={service.serviceCode} value={service.serviceCode}>
                      [{service.serviceCode}] {service.description || service.title_en || `Service ${service.serviceCode}`}
                    </option>
                  ))}
                </select>
              </div>
              {requeueService && parseInt(requeueService) !== currentTicket?.serviceID && (
                <div className="service-change-notice">
                  <strong>⚠️ Service will be changed:</strong><br />
                  From: {getServiceName(currentTicket?.serviceID)}<br />
                  To: {getServiceName(parseInt(requeueService))}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button 
                onClick={() => {
                  setShowRequeueModal(false);
                  setRequeueService('');
                }} 
                className="btn-secondary"
                disabled={loading}
              >
                Cancel
              </button>
              <button 
                onClick={handleRequeue}
                className="btn-primary"
                disabled={loading || !requeueService}
              >
                {requeueService && parseInt(requeueService) !== currentTicket?.serviceID 
                  ? 'Change Service & Requeue' 
                  : 'Requeue Ticket'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transfer Modal */}
      {showTransferModal && (
        <div className="modal-overlay" onClick={() => setShowTransferModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Transfer Ticket #{ticketLabel(currentTicket)}</h2>
              <button className="modal-close" onClick={() => setShowTransferModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <div className="transfer-mode" role="radiogroup" aria-label="Transfer to">
                <label className={transferMode === 'service' ? 'is-selected' : ''}>
                  <input type="radio" name="transferMode" checked={transferMode === 'service'} onChange={() => setTransferMode('service')} />
                  <span><strong>To a service</strong><small>Back in that service's queue, any of its agents can take the customer</small></span>
                </label>
                <label className={transferMode === 'agent' ? 'is-selected' : ''}>
                  <input type="radio" name="transferMode" checked={transferMode === 'agent'} onChange={() => setTransferMode('agent')} />
                  <span><strong>To an agent</strong><small>Only this agent; the customer waits in their "Transferred" list</small></span>
                </label>
              </div>

              {transferMode === 'service' ? (
                <>
                  <div className="form-group">
                    <label htmlFor="transferService">Service:</label>
                    <select
                      id="transferService"
                      value={transferService}
                      onChange={(e) => setTransferService(e.target.value)}
                      className="form-control"
                    >
                      <option value="">-- Select a service --</option>
                      {services.map(service => (
                        <option key={service.serviceCode} value={service.serviceCode}>
                          [{service.serviceCode}] {service.description || service.title_en || `Service ${service.serviceCode}`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="transfer-option">
                    <input type="checkbox" checked={transferUrgent} onChange={(e) => setTransferUrgent(e.target.checked)} />
                    <span><strong>Urgent</strong>: must be served right away (head of the queue). Otherwise the customer keeps their arrival time.</span>
                  </label>
                  <label className="transfer-option">
                    <input type="checkbox" checked={transferReturn} onChange={(e) => setTransferReturn(e.target.checked)} />
                    <span><strong>Send the customer back to me afterwards</strong>: you get them at your next "Next" to finish the file.</span>
                  </label>
                </>
              ) : (
                <div className="form-group">
                  <label htmlFor="transferAgent">Agent:</label>
                  <select
                    id="transferAgent"
                    value={selectedTransferAgent}
                    onChange={(e) => setSelectedTransferAgent(e.target.value)}
                    className="form-control"
                  >
                    <option value="">-- Select an agent --</option>
                    {agents
                      .filter(a => a.agentID !== agent?.agentID)
                      .map(a => (
                        <option key={a.agentID} value={a.agentID}>
                          {a.agentName} {a.agentCounter && a.agentCounter !== 'none' ? `(${a.agentCounter})` : ''}
                        </option>
                      ))}
                  </select>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button 
                onClick={() => setShowTransferModal(false)} 
                className="btn-secondary"
                disabled={loading}
              >
                Cancel
              </button>
              <button 
                onClick={handleTransferTicket}
                className="btn-primary"
                disabled={loading || (transferMode === 'agent' ? !selectedTransferAgent : !transferService)}
              >
                Transfer Ticket
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hold Tickets Modal */}
      {showHoldTickets && (
        <div className="modal-overlay" onClick={() => setShowHoldTickets(false)}>
          <div className="modal-content modal-large" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Tickets on Hold ({holdTickets.length})</h2>
              <button className="modal-close" onClick={() => setShowHoldTickets(false)}>✕</button>
            </div>
            <div className="modal-body">
              {holdTickets.length === 0 ? (
                <p className="empty-state">No tickets on hold</p>
              ) : (
                <div className="tickets-list">
                  {holdTickets.map(ticket => (
                    <div key={ticket.id} className="ticket-item">
                      <div className="ticket-item-header">
                        <h3>Ticket #{ticketLabel(ticket)}</h3>
                        {getStatusBadge(ticket.statusID)}
                      </div>
                      <div className="ticket-item-details">
                        <p><strong>Service:</strong> {getServiceName(ticket.serviceID)}</p>
                        <p><strong>Created:</strong> {new Date(ticket.createdAt).toLocaleString()}</p>
                        {ticket.counterName && <p><strong>Counter:</strong> {ticket.counterName}</p>}
                      </div>
                      <div className="ticket-item-actions">
                        <button 
                          onClick={() => handleResumeHoldTicket(ticket)}
                          disabled={loading}
                          className="btn-primary btn-sm"
                        >
                          ▶️ Resume
                        </button>
                        <button 
                          onClick={() => handleRevokeHoldTicket(ticket)}
                          disabled={loading}
                          className="btn-danger btn-sm"
                        >
                          ✕ Revoke
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button 
                onClick={() => setShowHoldTickets(false)} 
                className="btn-secondary"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transferred Tickets Modal */}
      {showTransferredTickets && (
        <div className="modal-overlay" onClick={() => setShowTransferredTickets(false)}>
          <div className="modal-content modal-large" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Transferred Tickets ({transferredTickets.length})</h2>
              <button className="modal-close" onClick={() => setShowTransferredTickets(false)}>✕</button>
            </div>
            <div className="modal-body">
              {transferredTickets.length === 0 ? (
                <p className="empty-state">No transferred tickets</p>
              ) : (
                <div className="tickets-list">
                  {transferredTickets.map(ticket => (
                    <div key={ticket.id} className="ticket-item">
                      <div className="ticket-item-header">
                        <h3>Ticket #{ticketLabel(ticket)}</h3>
                        {ticket.urgent
                          ? <span className="status-badge returned" title='You asked to get this customer back: they come with your next "Next"'>Back to you</span>
                          : getStatusBadge(ticket.statusID)}
                      </div>
                      <div className="ticket-item-details">
                        <p><strong>Service:</strong> {getServiceName(ticket.serviceID)}</p>
                        <p><strong>Created:</strong> {new Date(ticket.createdAt).toLocaleString()}</p>
                        {ticket.counterName && <p><strong>Counter:</strong> {ticket.counterName}</p>}
                      </div>
                      <div className="ticket-item-actions">
                        <button 
                          onClick={() => handleAcceptTransferredTicket(ticket)}
                          disabled={loading}
                          className="btn-success btn-sm"
                        >
                          ✓ Accept & Work
                        </button>
                        <button 
                          onClick={() => handleRevokeHoldTicket(ticket)}
                          disabled={loading}
                          className="btn-danger btn-sm"
                        >
                          ✕ Revoke
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button 
                onClick={() => setShowTransferredTickets(false)} 
                className="btn-secondary"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Queue Modal */}
      {showQueueModal && (
        <div className="modal-overlay" onClick={() => setShowQueueModal(false)}>
          <div className="modal-content modal-large" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Waiting Tickets in Queue ({queueTickets.length})</h2>
              <button className="modal-close" onClick={() => setShowQueueModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              {queueTickets.length === 0 ? (
                <p className="empty-state">No tickets in queue</p>
              ) : (
                <div className="queue-table-wrapper">
                  <table className="queue-table">
                    <thead>
                      <tr>
                        <th>Ticket #</th>
                        <th>Service</th>
                        <th>Time</th>
                        <th>Type</th>
                        <th>Possible Agents</th>
                      </tr>
                    </thead>
                    <tbody>
                      {queueTickets.map(ticket => (
                        <tr 
                          key={ticket.id}
                          className={`queue-row queue-row-${ticket.category} ${!ticket.eligibleAgents || ticket.eligibleAgents.length === 0 ? 'queue-row-alert' : ''}`}
                          title={ticket.category === 'priority' ? 'Priority service - Eligible for you' : ticket.category === 'regular' ? 'Regular service - Eligible for you' : 'Service not eligible for you'}
                        >
                          <td className="ticket-number">#{ticketLabel(ticket)}</td>
                          <td className="service-name">{getServiceName(ticket.serviceID)}</td>
                          <td className="wait-time">
                            {(() => {
                              const waitMs = Date.now() - new Date(ticket.createdAt).getTime();
                              const minutes = Math.floor(waitMs / 60000);
                              return `${minutes}m`;
                            })()}
                          </td>
                          <td className="ticket-type">
                            {ticket.category === 'priority' && <span className="type-badge type-priority">⭐ Priority</span>}
                            {ticket.category === 'regular' && <span className="type-badge type-regular">📋 Regular</span>}
                            {ticket.category === 'other' && <span className="type-badge type-other">❌ Not Eligible</span>}
                          </td>
                          <td className="agents-cell">
                            {ticket.eligibleAgents && ticket.eligibleAgents.length > 0 ? (
                              <div className="agents-list">
                                {ticket.eligibleAgents.map(a => (
                                  <span key={a.agentID} className="agent-badge">
                                    {a.agentName}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="no-agents">No agents eligible</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="queue-legend">
                <div className="legend-item">
                  <span className="legend-color priority"></span>
                  <span>Priority service (eligible for you)</span>
                </div>
                <div className="legend-item">
                  <span className="legend-color regular"></span>
                  <span>Regular service (eligible for you)</span>
                </div>
                <div className="legend-item">
                  <span className="legend-color other"></span>
                  <span>Other service (not eligible for you)</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AgentCaller;
