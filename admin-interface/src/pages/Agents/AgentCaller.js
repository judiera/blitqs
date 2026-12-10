import React, { useEffect, useMemo, useRef, useState } from 'react';
import api, { decodeToken, getToken, setAuthToken } from '../../api';
import { screensLabel } from '../../components/ScreenPicker';
import { useNavigate } from 'react-router-dom';
import Icon from '../../components/Icon';
import './AgentCaller.css';
import { ticketLabel } from '../../utils/ticketLabel';
import appBuild from '../../appBuild';
import { useAgentCallerExtension } from '../../modules';
import { initialLang, translator } from './agentCallerText';

/*
 * Agent workspace (/agent/caller): the customer being served in the middle, the lists (queue,
 * on hold, transferred, messages) always visible on the right, statistics on top.
 * English or French (agent's choice), keyboard shortcuts when not typing in a field.
 */

// Same codes as the backend (routes/tickets.js TICKET_STATUS)
const TICKET_STATUS = { DRAFT: -1, NEW: 0, ASSIGNED: 1, HOLD: 2, TRANSFERRED: 3, CLOSED: 4, CANCELLED: 5 };

const SHORTCUTS = [
  ['N', 'next'], ['R', 'recall'], ['C', 'close'], ['H', 'hold'], ['T', 'transfer'], ['Q', 'requeue'], ['B', 'sendBackShort'],
];

// Services that take tickets (a folder groups sub-services on the kiosk); hasChild is 'yes' / 'no'
const isLeaf = (s) => s.hasChild !== 'yes' && s.hasChild !== true;
const idOf = (a) => (a ? a.agentID || a.agentId || a.id : null);
const pad = (n) => String(n).padStart(2, '0');
/** 75 -> "1:15", 3725 -> "1:02:05" */
const duration = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
};
const since = (date, now) => (date ? (now - new Date(date).getTime()) / 1000 : 0);
const clock = (date, lang) => (date ? new Date(date).toLocaleTimeString(lang === 'fr' ? 'fr-FR' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : '–');

const AgentCaller = () => {
  const navigate = useNavigate();
  const [lang, setLang] = useState(initialLang);
  const t = useMemo(() => translator(lang), [lang]);
  useEffect(() => { localStorage.setItem('agentLang', lang); }, [lang]);

  const [agent, setAgent] = useState(null);
  const [currentTicket, setCurrentTicket] = useState(null);
  const [counts, setCounts] = useState(null);
  const [services, setServices] = useState([]);
  const [wrapUpCodes, setWrapUpCodes] = useState([]);
  const [agents, setAgents] = useState([]);
  const [counters, setCounters] = useState([]);
  const [changingCounter, setChangingCounter] = useState(false);
  const [showCounterPicker, setShowCounterPicker] = useState(false);
  const [holdTickets, setHoldTickets] = useState([]);
  const [transferredTickets, setTransferredTickets] = useState([]);
  const [queueTickets, setQueueTickets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null); // { text, error }
  const [selectedWrapUpCodes, setSelectedWrapUpCodes] = useState([]);
  const [wrapUpSearch, setWrapUpSearch] = useState('');
  const [notes, setNotes] = useState('');
  const [ticketFilter, setTicketFilter] = useState('priority'); // 'priority' | 'all'
  const [tab, setTab] = useState('queue'); // queue | hold | transferred | messages
  const [onlyMine, setOnlyMine] = useState(true);
  const [now, setNow] = useState(Date.now());

  // Transfer: to a service's queue (urgent = head of the queue, returnToMe = comes back to me) or to an agent
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferMode, setTransferMode] = useState('service');
  const [transferService, setTransferService] = useState('');
  const [selectedTransferAgent, setSelectedTransferAgent] = useState('');
  const [transferUrgent, setTransferUrgent] = useState(false);
  const [transferReturn, setTransferReturn] = useState(false);
  const [showRequeueModal, setShowRequeueModal] = useState(false);
  const [requeueService, setRequeueService] = useState('');

  // Messages between agents
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [messageSending, setMessageSending] = useState(false);

  const [autoCallOnAssign, setAutoCallOnAssign] = useState(() => localStorage.getItem('agentAutoCallOnAssign') === 'true');
  useEffect(() => { localStorage.setItem('agentAutoCallOnAssign', autoCallOnAssign ? 'true' : 'false'); }, [autoCallOnAssign]);

  // The screen choice moved to the counter (Administration › Counters): forget the old setting
  useEffect(() => { localStorage.removeItem('agentSelectedScreenId'); }, []);

  // Live timers
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const toastTimer = useRef(null);
  const showMessage = (text, error = false) => {
    setToast({ text, error });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), error ? 8000 : 4000);
  };
  const failed = (err, fallback) => showMessage(t('msgFailed', { error: err?.response?.data?.error || fallback || err?.message || '?' }), true);

  // BlitQS Pro additions (agent presence: status, banners, wake-up); nothing in Community
  const extension = useAgentCallerExtension({
    onCallNext: () => handleGetNextTicket(),
    onError: (message) => showMessage(message, true),
    onTaken: () => { if (agent) { fetchCounts(agent); fetchQueueTickets(agent); } },
  });

  /* ------------------------------------------------------------------ data */

  const fetchCounters = async () => {
    try {
      const res = await api.get('/counters', { params: { active: 1 } });
      setCounters(res.data || []);
    } catch (err) {
      console.error('Failed to fetch counters:', err.response?.data || err.message);
    }
  };

  const fetchAgentInfo = async (payload, openPickerIfNone = false) => {
    if (!payload) return;
    try {
      const res = await api.get('/agents/me');
      const agentData = { ...payload, ...res.data };
      setAgent(agentData);
      if (openPickerIfNone && !hasCounter(agentData)) setShowCounterPicker(true);
      setTicketFilter(agentData.treatPriorityAsRegular === 'yes' ? 'all' : 'priority');
    } catch (err) {
      console.error('Failed to fetch agent info:', err);
    }
  };

  const fetchAttachedWrapUpCodes = async (ticketID) => {
    try {
      const res = await api.get(`/tickets/${ticketID}/wrapupcodes`);
      setSelectedWrapUpCodes((res.data || []).map(code => code.id));
    } catch (err) {
      setSelectedWrapUpCodes([]);
    }
  };

  const fetchAssignedTicket = async (payload) => {
    try {
      const res = await api.get('/tickets/list', { params: { agentID: idOf(payload), statusID: TICKET_STATUS.ASSIGNED, limit: 1 } });
      const assigned = res.data?.tickets?.[0] || null;
      setCurrentTicket(assigned);
      setSelectedWrapUpCodes([]);
      if (assigned?.id) await fetchAttachedWrapUpCodes(assigned.id);
    } catch (err) {
      console.error('Failed to fetch assigned ticket:', err.response?.data || err.message);
    }
  };

  const fetchCounts = async (payload) => {
    if (!payload) return;
    try {
      const res = await api.get(`/tickets/ticketCounts/${idOf(payload)}`);
      setCounts(res.data);
    } catch (err) {
      console.error('Failed to fetch counts:', err.response?.data || err.message);
    }
  };

  const fetchServices = async () => {
    try {
      const res = await api.get('/services');
      setServices(res.data || []);
    } catch (err) {
      console.error('Failed to fetch services:', err.response?.data || err.message);
    }
  };

  const fetchWrapUpCodes = async () => {
    try {
      const res = await api.get('/wrapUpCodes');
      setWrapUpCodes((res.data || []).filter(c => c.isActive !== false)); // disabled codes are not offered
    } catch (err) {
      console.error('Failed to fetch wrap-up codes:', err.response?.data || err.message);
    }
  };

  const fetchAgents = async () => {
    try {
      const res = await api.get('/agents');
      setAgents(res.data || []);
    } catch (err) {
      console.error('Failed to fetch agents:', err.response?.data || err.message);
    }
  };

  const fetchHoldTickets = async (payload) => {
    if (!payload) return;
    try {
      const res = await api.get('/tickets/list', { params: { agentID: idOf(payload), statusID: TICKET_STATUS.HOLD, limit: 100 } });
      setHoldTickets(res.data?.tickets || []);
    } catch (err) {
      console.error('Failed to fetch hold tickets:', err);
    }
  };

  const fetchTransferredTickets = async (payload) => {
    if (!payload) return;
    try {
      const res = await api.get('/tickets/list', { params: { agentID: idOf(payload), statusID: TICKET_STATUS.TRANSFERRED, limit: 100 } });
      setTransferredTickets(res.data?.tickets || []);
    } catch (err) {
      console.error('Failed to fetch transferred tickets:', err);
    }
  };

  const fetchQueueTickets = async (payload) => {
    if (!payload) return;
    try {
      const res = await api.get(`/tickets/queue/${idOf(payload)}`);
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
      localStorage.setItem('agentMessages', JSON.stringify(msgs));
    } catch (err) {
      console.error('Failed to load messages:', err);
    }
  };

  /** Everything that changes when a ticket moves. */
  const refreshLists = (a = agent) => {
    if (!a) return;
    fetchCounts(a);
    fetchQueueTickets(a);
    fetchHoldTickets(a);
    fetchTransferredTickets(a);
  };

  useEffect(() => {
    const token = getToken();
    if (!token) {
      window.location.assign('/login?next=%2Fagent%2Fcaller');
      return undefined;
    }
    setAuthToken(token);
    const payload = decodeToken(token);
    setAgent(payload || null);
    if (!payload) {
      showMessage('Invalid session. Please sign in again.', true);
      return undefined;
    }
    fetchAssignedTicket(payload);
    fetchServices();
    fetchWrapUpCodes();
    fetchAgents();
    fetchCounters();
    refreshLists(payload);
    // The token may be older than the last counter change: read the agent from the server
    fetchAgentInfo(payload, true);
    try {
      const cached = localStorage.getItem('agentMessages');
      if (cached) setMessages(JSON.parse(cached));
    } catch { /* ignore */ }
    loadMessages();

    const interval = setInterval(() => {
      refreshLists(payload);
      loadMessages();
    }, 15000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* --------------------------------------------------------------- counter */

  const hasCounter = (a) => !!a && (a.counterID != null || (a.agentCounter && a.agentCounter !== 'none'));
  const myCounter = counters.find(c => agent && c.id === agent.counterID) || null;
  const allowedIds = Array.isArray(agent?.allowedCounters) ? agent.allowedCounters : null;
  const myCounters = useMemo(
    () => (allowedIds ? counters.filter(c => allowedIds.includes(c.id)) : counters),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [counters, JSON.stringify(allowedIds)],
  );

  const chooseCounter = async (counter) => {
    if (!agent) return;
    setChangingCounter(true);
    try {
      const res = await api.put(`/agents/${idOf(agent)}/counter`, { counterID: counter ? counter.id : null });
      const { agentCounter, counterID, screenID, sharedWith } = res.data || {};
      setAgent(prev => ({ ...prev, agentCounter, counterID, screenID: screenID ?? prev?.screenID }));
      setShowCounterPicker(false);
      if (counter) {
        const names = (sharedWith || []).map(a => a.agentName).join(', ');
        showMessage(t('msgCounter', { counter: agentCounter, shared: names ? t('msgCounterShared', { names }) : '' }));
      } else {
        showMessage(t('msgCounterLeft'));
      }
      fetchCounters();
    } catch (err) {
      failed(err);
    } finally {
      setChangingCounter(false);
    }
  };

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

  /* ---------------------------------------------------------------- labels */

  const getServiceName = (serviceID) => {
    const s = services.find(x => Number(x.serviceCode) === Number(serviceID));
    if (!s) return `${t('service')} ${serviceID ?? ''}`;
    return (lang === 'fr' ? s.title_fr || s.description_fr : s.title_en || s.description_en) || s.description || s.title_fr || s.title_en || `${t('service')} ${serviceID}`;
  };
  const agentName = (agentID) => agents.find(a => Number(a.agentID) === Number(agentID))?.agentName || '?';
  const codeLabel = (c) => [c.N1, c.N2, c.N3].filter(v => v && v !== 'NA').join(' › ');

  const resetWork = () => {
    setNotes('');
    setSelectedWrapUpCodes([]);
    setWrapUpSearch('');
  };

  /* --------------------------------------------------------------- actions */

  const handleGetNextTicket = async () => {
    if (!agent) return;
    try {
      setLoading(true);
      const res = await api.post('/tickets/ticketForMe', {
        agentID: idOf(agent),
        treatPriorityAsRegular: ticketFilter === 'all' ? 'yes' : 'no',
      });
      const { ticket, breachSuggestion } = res.data || {};
      if (!ticket) { showMessage(t('msgNoTicket'), true); return; }
      setCurrentTicket(ticket);
      resetWork();
      await fetchAttachedWrapUpCodes(ticket.id);
      showMessage(breachSuggestion ? `${breachSuggestion.message}. ${t('msgAssigned', { label: ticketLabel(ticket) })}` : t('msgAssigned', { label: ticketLabel(ticket) }));
      if (autoCallOnAssign) await handleCallTicket(ticket, true);
      refreshLists();
    } catch (err) {
      const message = err?.response?.data?.error || '';
      if (/no available/i.test(message)) showMessage(t('msgNoTicket'), true);
      else failed(err);
      if (/no counter/i.test(message)) setShowCounterPicker(true);
    } finally {
      setLoading(false);
    }
  };

  const handleCallTicket = async (ticketOverride = null, quiet = false) => {
    const ticket = ticketOverride || currentTicket;
    if (!ticket?.id) return;
    try {
      setLoading(true);
      const res = await api.put('/tickets/call', { ticketID: ticket.id }); // screens of the agent's counter
      if (res.data) setCurrentTicket(res.data);
      if (!quiet) showMessage(t('msgCalled', { label: ticketLabel(ticket) }));
    } catch (err) {
      failed(err);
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
    if (!currentTicket?.id) return;
    const label = ticketLabel(currentTicket);
    if (newStatusID === TICKET_STATUS.CANCELLED && !window.confirm(t('confirmRevoke', { label }))) return;
    const ticketID = currentTicket.id;
    try {
      setLoading(true);
      await saveNotes(ticketID);
      if (newStatusID === TICKET_STATUS.CLOSED && selectedWrapUpCodes.length > 0) {
        try {
          await api.post(`/tickets/${ticketID}/wrapupcodes`, { wrapUpCodeIDs: selectedWrapUpCodes });
        } catch (err) {
          console.warn('Failed to attach wrap-up codes:', err.response?.data || err.message); // the ticket is closed anyway
        }
      }
      const res = await api.put('/tickets/changeStatus', { ticketID, newStatusID });
      const done = { [TICKET_STATUS.HOLD]: 'msgHold', [TICKET_STATUS.CLOSED]: 'msgClosed', [TICKET_STATUS.CANCELLED]: 'msgRevoked' };
      showMessage(t(done[newStatusID] || 'msgClosed', { label }));
      if ([TICKET_STATUS.CLOSED, TICKET_STATUS.CANCELLED, TICKET_STATUS.HOLD].includes(newStatusID)) {
        resetWork();
        setCurrentTicket(null);
      } else if (res.data) {
        setCurrentTicket(res.data);
      }
      refreshLists();
    } catch (err) {
      failed(err);
    } finally {
      setLoading(false);
    }
  };

  const openRequeueModal = () => {
    if (!currentTicket) return;
    setRequeueService(String(currentTicket.serviceID));
    setShowRequeueModal(true);
  };

  const handleRequeue = async () => {
    if (!currentTicket?.id) return;
    const ticketID = currentTicket.id;
    const label = ticketLabel(currentTicket);
    try {
      setLoading(true);
      await saveNotes(ticketID);
      if (requeueService && Number(requeueService) !== Number(currentTicket.serviceID)) {
        await api.put(`/tickets/${ticketID}`, { serviceID: Number(requeueService) });
      }
      await api.put('/tickets/requeue', { ticketID });
      showMessage(t('msgRequeued', { label }));
      setShowRequeueModal(false);
      setCurrentTicket(null);
      resetWork();
      refreshLists();
    } catch (err) {
      failed(err);
    } finally {
      setLoading(false);
    }
  };

  const takeTicket = async (ticket, request, messageKey) => {
    try {
      setLoading(true);
      const res = await request();
      const taken = res.data?.ticket || res.data || ticket;
      setCurrentTicket(taken);
      resetWork();
      await fetchAttachedWrapUpCodes(taken.id);
      showMessage(t(messageKey, { label: ticketLabel(ticket) }));
      if (autoCallOnAssign) await handleCallTicket(taken, true);
      refreshLists();
    } catch (err) {
      failed(err);
    } finally {
      setLoading(false);
    }
  };
  const handleResumeHoldTicket = (ticket) => takeTicket(ticket, () => api.put('/tickets/changeStatus', { ticketID: ticket.id, newStatusID: TICKET_STATUS.ASSIGNED }), 'msgResumed');
  // Takes the ticket at this agent's counter (screens, SLA kept)
  const handleAcceptTransferredTicket = (ticket) => takeTicket(ticket, () => api.put(`/tickets/${ticket.id}/accept`), 'msgAccepted');

  const handleRevokeListTicket = async (ticket) => {
    const label = ticketLabel(ticket);
    if (!window.confirm(t('confirmRevoke', { label }))) return;
    try {
      setLoading(true);
      await api.put('/tickets/changeStatus', { ticketID: ticket.id, newStatusID: TICKET_STATUS.CANCELLED });
      showMessage(t('msgRevoked', { label }));
      refreshLists();
    } catch (err) {
      failed(err);
    } finally {
      setLoading(false);
    }
  };

  const openTransferModal = () => {
    if (!currentTicket) return;
    setTransferMode('service');
    setTransferService('');
    setSelectedTransferAgent('');
    setTransferUrgent(false);
    setTransferReturn(false);
    setShowTransferModal(true);
  };

  const handleTransferTicket = async () => {
    const toAgent = transferMode === 'agent';
    if (!currentTicket?.id || (toAgent ? !selectedTransferAgent : !transferService)) return;
    const ticketID = currentTicket.id;
    const label = ticketLabel(currentTicket);
    try {
      setLoading(true);
      await saveNotes(ticketID); // before the transfer: the note is from this agent
      await api.put(`/tickets/${ticketID}/transfer`, toAgent
        ? { toAgentID: Number(selectedTransferAgent) }
        : { toServiceID: Number(transferService), urgent: transferUrgent, returnToMe: transferReturn });
      showMessage(toAgent
        ? t('msgTransferredAgent', { label, name: agentName(selectedTransferAgent) })
        : t('msgTransferredService', {
          label,
          service: getServiceName(Number(transferService)),
          urgent: transferUrgent ? t('msgUrgentSuffix') : '',
          back: transferReturn ? t('msgBackSuffix') : '',
        }));
      setShowTransferModal(false);
      setCurrentTicket(null);
      resetWork();
      refreshLists();
    } catch (err) {
      failed(err);
    } finally {
      setLoading(false);
    }
  };

  /** The agent who sent this customer here wants them back (e.g. after the payment). */
  const canSendBack = !!(currentTicket?.returnAgentID && Number(currentTicket.returnAgentID) !== Number(idOf(agent)));
  const handleReturnTicket = async () => {
    if (!canSendBack) return;
    const ticketID = currentTicket.id;
    const name = agentName(currentTicket.returnAgentID);
    try {
      setLoading(true);
      await saveNotes(ticketID);
      const res = await api.put(`/tickets/${ticketID}/return`);
      showMessage(res.data?.to === 'queue'
        ? t('msgSentBackQueue', { name, service: getServiceName(res.data.ticket?.serviceID) })
        : t('msgSentBack', { name }));
      setCurrentTicket(null);
      resetWork();
      refreshLists();
    } catch (err) {
      failed(err);
    } finally {
      setLoading(false);
    }
  };

  // Sent (and saved by the server) with the next "Next customer". The old page called
  // /tickets/ticketForMe here, which also handed out a customer.
  const handleTicketFilterChange = (filter) => setTicketFilter(filter);

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!messageText.trim()) return;
    try {
      setMessageSending(true);
      await api.post('/messages/broadcast', { message: messageText });
      setMessageText('');
      showMessage(t('msgMessageSent'));
      loadMessages();
    } catch (err) {
      failed(err);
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
    } catch (err) {
      failed(err);
    }
  };

  const handleLogout = () => {
    extension.onLogout?.();
    localStorage.removeItem('token');
    setAuthToken(null);
    window.location.assign('/welcome?stay'); // full reload resets the app's signed-in state
  };

  /* -------------------------------------------------------------- keyboard */

  const anyModal = showTransferModal || showRequeueModal || showCounterPicker;
  const keyActions = useRef({});
  keyActions.current = {
    n: () => !currentTicket && hasCounter(agent) && handleGetNextTicket(),
    r: () => currentTicket && handleCallTicket(),
    c: () => currentTicket && handleChangeStatus(TICKET_STATUS.CLOSED),
    h: () => currentTicket && handleChangeStatus(TICKET_STATUS.HOLD),
    t: () => currentTicket && openTransferModal(),
    q: () => currentTicket && openRequeueModal(),
    b: () => canSendBack && handleReturnTicket(),
  };
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      const tag = (e.target.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select'].includes(tag) || e.target.isContentEditable) return;
      if (e.key === 'Escape') {
        setShowTransferModal(false);
        setShowRequeueModal(false);
        if (hasCounter(agent)) setShowCounterPicker(false);
        return;
      }
      if (anyModal || loading) return;
      const action = keyActions.current[e.key.toLowerCase()];
      if (action) { e.preventDefault(); action(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyModal, loading, agent]);

  /* ---------------------------------------------------------------- render */

  const label = currentTicket ? ticketLabel(currentTicket) : '';
  const returned = transferredTickets.filter(x => x.urgent).length;
  const visibleQueue = onlyMine ? queueTickets.filter(x => x.category !== 'other') : queueTickets;
  const filteredCodes = wrapUpSearch.trim()
    ? wrapUpCodes.filter(c => codeLabel(c).toLowerCase().includes(wrapUpSearch.trim().toLowerCase()))
    : wrapUpCodes;
  const myQueue = counts?.myQueueCount ?? 0;

  const Kbd = ({ k }) => <kbd className="ac-kbd">{k}</kbd>;
  const Stat = ({ value, label: text, tone }) => (
    <div className={`ac-stat ${tone ? `ac-stat-${tone}` : ''}`}>
      <span className="ac-stat-value">{value ?? 0}</span>
      <span className="ac-stat-label">{text}</span>
    </div>
  );
  const TabButton = ({ id, text, count, tone }) => (
    <button type="button" role="tab" aria-selected={tab === id} className={`ac-tab ${tab === id ? 'is-active' : ''}`} onClick={() => setTab(id)}>
      {text}
      <span className={`ac-count ${tone && count ? `ac-count-${tone}` : ''}`}>{count}</span>
    </button>
  );

  return (
    <div className="ac">
      {/* ---------- top bar ---------- */}
      <header className="ac-top">
        <div className="ac-brand">
          <Icon name="headset" size={18} />
          <span className="ac-brand-name">BlitQS</span>
          <span className="ac-brand-sub">{t('appTitle')}</span>
          <span className="ac-version" title={appBuild.commit ? `commit ${appBuild.commit}` : undefined}>{appBuild.label}</span>
        </div>

        {agent && (
          <div className="ac-who">
            <span className="ac-agent"><Icon name="user" size={14} /> {agent.agentName || 'Agent'}</span>
            <button
              type="button"
              className={`ac-counter-btn ${hasCounter(agent) ? '' : 'is-missing'}`}
              onClick={() => { fetchCounters(); setShowCounterPicker(true); }}
              title={`${t('counter')}${myCounter ? ` · ${t('shownOn')}: ${screensLabel(myCounter.screenID)}` : ''}`}
            >
              <Icon name="desk" size={14} />
              {hasCounter(agent) ? <strong>{agent.agentCounter}</strong> : t('chooseCounter')}
              {myCounter && <span className="ac-counter-screens"><Icon name="monitor" size={12} /> {screensLabel(myCounter.screenID)}</span>}
            </button>
            {extension.toolbar}
          </div>
        )}

        <div className="ac-top-right">
          <div className="ac-segmented" role="group" title={t('modeHint')}>
            <button type="button" className={ticketFilter === 'priority' ? 'is-active' : ''} onClick={() => handleTicketFilterChange('priority')}>{t('modePriority')}</button>
            <button type="button" className={ticketFilter === 'all' ? 'is-active' : ''} onClick={() => handleTicketFilterChange('all')}>{t('modeAll')}</button>
          </div>
          <label className="ac-switch" title={t('autoCallHint')}>
            <input type="checkbox" checked={autoCallOnAssign} onChange={(e) => setAutoCallOnAssign(e.target.checked)} />
            <span className="ac-switch-track" aria-hidden="true" />
            {t('autoCall')}
          </label>
          <div className="ac-segmented ac-lang" role="group" aria-label={t('language')}>
            <button type="button" className={lang === 'fr' ? 'is-active' : ''} onClick={() => setLang('fr')}>FR</button>
            <button type="button" className={lang === 'en' ? 'is-active' : ''} onClick={() => setLang('en')}>EN</button>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/')} title={t('dashboard')}><Icon name="home" /></button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout} title={t('logout')}><Icon name="logout" /></button>
        </div>
      </header>

      {extension.banners}

      {toast && (
        <div className={`ac-toast ${toast.error ? 'is-error' : ''}`} role="status">
          <Icon name={toast.error ? 'alert' : 'info'} size={16} />
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="✕">✕</button>
        </div>
      )}

      {/* ---------- statistics ---------- */}
      <section className="ac-stats">
        <Stat value={myQueue} label={t('statMine')} tone="accent" />
        <Stat value={counts?.priorityQueueCount} label={t('statPriority')} tone="warning" />
        <Stat value={counts?.regularQueueCount} label={t('statRegular')} />
        <Stat value={counts?.openTicketsCount} label={t('statAll')} />
        <Stat value={counts?.holdTicketsCount} label={t('statHold')} />
        <Stat value={counts?.closedTicketsCount} label={t('statClosed')} tone="success" />
        <Stat value={counts?.revokedTicketsCount} label={t('statRevoked')} />
      </section>

      <div className="ac-body">
        {/* ---------- current customer ---------- */}
        <main className="ac-main">
          {currentTicket ? (
            <section className="ac-card ac-current">
              <div className="ac-current-head">
                <div>
                  <div className="ac-section-title">{t('current')}</div>
                  <div className="ac-ticket-number">{label}</div>
                  <div className="ac-ticket-service">{getServiceName(currentTicket.serviceID)}</div>
                </div>
                <div className="ac-chips">
                  {currentTicket.isPriority && <span className="ac-chip ac-chip-warning">{t('typePriority')}</span>}
                  {canSendBack && <span className="ac-chip ac-chip-info" title={t('sendBackHint', { name: agentName(currentTicket.returnAgentID) })}>↪ {agentName(currentTicket.returnAgentID)}</span>}
                </div>
              </div>

              <dl className="ac-facts">
                <div><dt>{t('arrived')}</dt><dd>{clock(currentTicket.createdAt, lang)}</dd></div>
                <div><dt>{t('waited')}</dt><dd className="ac-mono">{duration(((currentTicket.assignedAt ? new Date(currentTicket.assignedAt).getTime() : now) - new Date(currentTicket.createdAt).getTime()) / 1000)}</dd></div>
                <div><dt>{t('servingFor')}</dt><dd className="ac-mono ac-live">{duration(since(currentTicket.assignedAt || currentTicket.showTime || currentTicket.updatedAt, now))}</dd></div>
                <div><dt>{t('calledOn')}</dt><dd>{currentTicket.showTime ? `${clock(currentTicket.showTime, lang)} · ${screensLabel(currentTicket.screenId)}` : t('notCalled')}</dd></div>
              </dl>

              <div className="ac-actions">
                <button type="button" className="btn btn-primary ac-btn-lg" onClick={() => handleCallTicket()} disabled={loading}>
                  <Icon name="monitor" /> {currentTicket.showTime ? t('recall') : t('call')} <Kbd k="R" />
                </button>
                <button type="button" className="btn btn-success ac-btn-lg" onClick={() => handleChangeStatus(TICKET_STATUS.CLOSED)} disabled={loading}>
                  ✓ {t('close')} <Kbd k="C" />
                </button>
                {canSendBack && (
                  <button type="button" className="btn btn-primary ac-btn-lg" onClick={handleReturnTicket} disabled={loading} title={t('sendBackHint', { name: agentName(currentTicket.returnAgentID) })}>
                    ↪ {t('sendBack', { name: agentName(currentTicket.returnAgentID) })} <Kbd k="B" />
                  </button>
                )}
              </div>
              <div className="ac-actions ac-actions-secondary">
                <button type="button" className="btn" onClick={() => handleChangeStatus(TICKET_STATUS.HOLD)} disabled={loading}>⏸ {t('hold')} <Kbd k="H" /></button>
                <button type="button" className="btn" onClick={openTransferModal} disabled={loading}>⇄ {t('transfer')} <Kbd k="T" /></button>
                <button type="button" className="btn" onClick={openRequeueModal} disabled={loading}>↩ {t('requeue')} <Kbd k="Q" /></button>
                <span className="ac-spacer" />
                <button type="button" className="btn btn-ghost ac-danger-text" onClick={() => handleChangeStatus(TICKET_STATUS.CANCELLED)} disabled={loading}>✕ {t('revoke')}</button>
              </div>

              <div className="ac-work">
                <div className="ac-work-block">
                  <div className="ac-block-head">
                    <span className="ac-section-title">{t('wrapUp')}</span>
                    {selectedWrapUpCodes.length > 0 && <span className="ac-muted">{t('wrapUpSelected', { n: selectedWrapUpCodes.length })}</span>}
                    {wrapUpCodes.length > 8 && (
                      <input className="ac-search" type="search" value={wrapUpSearch} onChange={(e) => setWrapUpSearch(e.target.value)} placeholder={t('wrapUpSearch')} />
                    )}
                  </div>
                  {wrapUpCodes.length === 0 ? (
                    <p className="ac-muted">{t('wrapUpNone')}</p>
                  ) : (
                    <div className="ac-codes">
                      {filteredCodes.map(code => {
                        const on = selectedWrapUpCodes.includes(code.id);
                        return (
                          <button
                            type="button"
                            key={code.id}
                            className={`ac-code ${on ? 'is-on' : ''}`}
                            aria-pressed={on}
                            onClick={() => setSelectedWrapUpCodes(prev => (prev.includes(code.id) ? prev.filter(id => id !== code.id) : [...prev, code.id]))}
                          >
                            {on ? '✓ ' : ''}{codeLabel(code)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="ac-work-block">
                  <label className="ac-section-title" htmlFor="ac-notes">{t('notes')}</label>
                  <textarea id="ac-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('notesPlaceholder')} rows={3} />
                </div>
              </div>
            </section>
          ) : (
            <section className="ac-card ac-idle">
              <Icon name="ticket" size={40} strokeWidth={1.2} />
              <h2>{t('noTicketTitle')}</h2>
              {hasCounter(agent) ? (
                <>
                  <p>{myQueue ? t('noTicketText', { n: myQueue }) : t('noTicketTextNone')}</p>
                  <button type="button" className="btn btn-primary ac-btn-xl" onClick={() => handleGetNextTicket()} disabled={loading}>
                    {t('next')} <Kbd k="N" />
                  </button>
                  {returned > 0 && <p className="ac-note-info">↩ {t('backToYouHint')}</p>}
                </>
              ) : (
                <>
                  <p>{t('noCounterText')}</p>
                  <button type="button" className="btn btn-primary ac-btn-xl" onClick={() => { fetchCounters(); setShowCounterPicker(true); }}>
                    <Icon name="desk" /> {t('chooseCounter')}
                  </button>
                </>
              )}
            </section>
          )}

          <div className="ac-shortcuts" title={t('shortcutsHint')}>
            <span>{t('shortcuts')}:</span>
            {SHORTCUTS.map(([k, key]) => <span key={k}><Kbd k={k} /> {t(key)}</span>)}
            <span><Kbd k="Esc" /> {t('cancel')}</span>
          </div>
        </main>

        {/* ---------- lists ---------- */}
        <aside className="ac-card ac-side">
          <div className="ac-tabs" role="tablist">
            <TabButton id="queue" text={t('tabQueue')} count={queueTickets.filter(x => x.category !== 'other').length} />
            <TabButton id="hold" text={t('tabHold')} count={holdTickets.length} tone="warning" />
            <TabButton id="transferred" text={t('tabTransferred')} count={transferredTickets.length} tone="info" />
            <TabButton id="messages" text={t('tabMessages')} count={messages.length} />
          </div>

          <div className="ac-tab-body">
            {tab === 'queue' && (
              <>
                <label className="ac-check">
                  <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> {t('onlyMine')}
                </label>
                {visibleQueue.length === 0 ? <p className="ac-empty">{t('emptyQueue')}</p> : (
                  <table className="ac-table">
                    <thead>
                      <tr><th>{t('colTicket')}</th><th>{t('colService')}</th><th className="ac-num">{t('colWait')}</th><th>{t('colType')}</th><th>{t('colAgents')}</th></tr>
                    </thead>
                    <tbody>
                      {visibleQueue.map(x => (
                        <tr key={x.id} className={x.category === 'other' ? 'is-dim' : ''}>
                          <td className="ac-mono ac-strong">{ticketLabel(x)}{x.urgent && <span className="ac-chip ac-chip-danger ac-chip-sm">{t('urgent')}</span>}</td>
                          <td>{getServiceName(x.serviceID)}</td>
                          <td className="ac-num ac-mono">{duration(since(x.createdAt, now))}</td>
                          <td>
                            {x.category === 'priority' && <span className="ac-chip ac-chip-warning ac-chip-sm">{t('typePriority')}</span>}
                            {x.category === 'regular' && <span className="ac-chip ac-chip-sm">{t('typeRegular')}</span>}
                            {x.category === 'other' && <span className="ac-muted">{t('typeOther')}</span>}
                          </td>
                          <td className="ac-agents" title={(x.eligibleAgents || []).map(a => a.agentName).join(', ')}>
                            {(x.eligibleAgents || []).length ? (x.eligibleAgents || []).map(a => a.agentName).join(', ') : <span className="ac-danger-text">{t('noAgent')}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}

            {tab === 'hold' && (holdTickets.length === 0 ? <p className="ac-empty">{t('emptyHold')}</p> : (
              <ul className="ac-list">
                {holdTickets.map(x => (
                  <li key={x.id}>
                    <div className="ac-list-main">
                      <span className="ac-mono ac-strong">{ticketLabel(x)}</span>
                      <span>{getServiceName(x.serviceID)}</span>
                      <span className="ac-muted">{t('since', { t: clock(x.updatedAt, lang) })}</span>
                    </div>
                    <div className="ac-list-actions">
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => handleResumeHoldTicket(x)} disabled={loading || !!currentTicket}>{t('resume')}</button>
                      <button type="button" className="btn btn-ghost btn-sm ac-danger-text" onClick={() => handleRevokeListTicket(x)} disabled={loading}>{t('revoke')}</button>
                    </div>
                  </li>
                ))}
              </ul>
            ))}

            {tab === 'transferred' && (transferredTickets.length === 0 ? <p className="ac-empty">{t('emptyTransferred')}</p> : (
              <ul className="ac-list">
                {transferredTickets.map(x => (
                  <li key={x.id}>
                    <div className="ac-list-main">
                      <span className="ac-mono ac-strong">{ticketLabel(x)}</span>
                      <span>{getServiceName(x.serviceID)}</span>
                      {x.urgent
                        ? <span className="ac-chip ac-chip-info ac-chip-sm" title={t('backToYouHint')}>↩ {t('backToYou')}</span>
                        : <span className="ac-muted">{t('since', { t: clock(x.updatedAt, lang) })}</span>}
                    </div>
                    <div className="ac-list-actions">
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => handleAcceptTransferredTicket(x)} disabled={loading || !!currentTicket}>{t('accept')}</button>
                      <button type="button" className="btn btn-ghost btn-sm ac-danger-text" onClick={() => handleRevokeListTicket(x)} disabled={loading}>{t('revoke')}</button>
                    </div>
                  </li>
                ))}
              </ul>
            ))}

            {tab === 'messages' && (
              <div className="ac-messages">
                <form onSubmit={handleSendMessage} className="ac-message-form">
                  <textarea value={messageText} onChange={(e) => setMessageText(e.target.value)} placeholder={t('messagePlaceholder')} rows={2} disabled={messageSending} />
                  <button type="submit" className="btn btn-primary btn-sm" disabled={messageSending || !messageText.trim()}>{messageSending ? t('sending') : t('send')}</button>
                </form>
                {messages.length === 0 ? <p className="ac-empty">{t('messagesEmpty')}</p> : (
                  <ul className="ac-list ac-message-list">
                    {messages.slice().reverse().map(m => (
                      <li key={m.id}>
                        <div className="ac-message">
                          <div className="ac-message-head">
                            <strong>{m.fromAgentName}</strong>
                            <span className="ac-muted">{new Date(m.timestamp).toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' })}</span>
                            <button type="button" className="ac-icon-btn" onClick={() => handleDeleteMessage(m.id)} title={t('deleteMessage')}>✕</button>
                          </div>
                          <div>{m.message}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* ---------- counter picker ---------- */}
      {showCounterPicker && (
        <div className="ac-overlay" onClick={() => hasCounter(agent) && setShowCounterPicker(false)}>
          <div className="ac-dialog ac-dialog-wide" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2>{t('pickerTitle')}</h2>
            <p className="ac-muted">{t('pickerText')}</p>
            {myCounters.length === 0 ? (
              <p className="ac-empty">{allowedIds ? t('pickerNoneAllowed') : t('pickerNone')}</p>
            ) : (
              <div className="ac-counter-grid">
                {myCounters.map(c => {
                  const mine = agent && (agent.counterID === c.id || (agent.counterID == null && agent.agentCounter === c.name));
                  const others = (c.agents || []).filter(a => a.agentID !== agent?.agentID);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`ac-counter-option ${mine ? 'is-current' : ''} ${others.length ? 'is-busy' : ''}`}
                      disabled={changingCounter}
                      onClick={() => (mine ? setShowCounterPicker(false) : chooseCounter(c))}
                    >
                      <span className="ac-counter-name">{c.name}</span>
                      <span className="ac-muted">{mine ? t('yourCounter') : others.length ? t('inUse', { names: others.map(a => a.agentName).join(', ') }) : t('free')}</span>
                      <span className="ac-muted"><Icon name="monitor" size={12} /> {screensLabel(c.screenID)}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {hasCounter(agent) && (
              <div className="ac-dialog-actions">
                <button type="button" className="btn" disabled={changingCounter} onClick={() => chooseCounter(null)}>{t('leaveCounter')}</button>
                <button type="button" className="btn btn-primary" onClick={() => setShowCounterPicker(false)}>{t('done')}</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------- transfer ---------- */}
      {showTransferModal && currentTicket && (
        <div className="ac-overlay" onClick={() => setShowTransferModal(false)}>
          <div className="ac-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2>{t('transferTitle', { label })}</h2>
            <div className="ac-choice" role="radiogroup">
              <label className={transferMode === 'service' ? 'is-selected' : ''}>
                <input type="radio" name="ac-transfer" checked={transferMode === 'service'} onChange={() => setTransferMode('service')} />
                <span><strong>{t('toService')}</strong><small>{t('toServiceHint')}</small></span>
              </label>
              <label className={transferMode === 'agent' ? 'is-selected' : ''}>
                <input type="radio" name="ac-transfer" checked={transferMode === 'agent'} onChange={() => setTransferMode('agent')} />
                <span><strong>{t('toAgent')}</strong><small>{t('toAgentHint')}</small></span>
              </label>
            </div>
            {transferMode === 'service' ? (
              <>
                <select value={transferService} onChange={(e) => setTransferService(e.target.value)} autoFocus>
                  <option value="">{t('chooseService')}</option>
                  {services.filter(isLeaf).map(s => <option key={s.serviceCode} value={s.serviceCode}>{getServiceName(s.serviceCode)}</option>)}
                </select>
                <label className="ac-check ac-check-block">
                  <input type="checkbox" checked={transferUrgent} onChange={(e) => setTransferUrgent(e.target.checked)} />
                  <span>{t('urgentOption')}</span>
                </label>
                <label className="ac-check ac-check-block">
                  <input type="checkbox" checked={transferReturn} onChange={(e) => setTransferReturn(e.target.checked)} />
                  <span>{t('returnOption')}</span>
                </label>
              </>
            ) : (
              <select value={selectedTransferAgent} onChange={(e) => setSelectedTransferAgent(e.target.value)} autoFocus>
                <option value="">{t('chooseAgent')}</option>
                {agents.filter(a => Number(a.agentID) !== Number(idOf(agent))).map(a => (
                  <option key={a.agentID} value={a.agentID}>{a.agentName}{a.agentCounter && a.agentCounter !== 'none' ? ` (${a.agentCounter})` : ''}</option>
                ))}
              </select>
            )}
            <div className="ac-dialog-actions">
              <button type="button" className="btn" onClick={() => setShowTransferModal(false)} disabled={loading}>{t('cancel')}</button>
              <button type="button" className="btn btn-primary" onClick={handleTransferTicket} disabled={loading || (transferMode === 'agent' ? !selectedTransferAgent : !transferService)}>{t('confirmTransfer')}</button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- back to queue ---------- */}
      {showRequeueModal && currentTicket && (
        <div className="ac-overlay" onClick={() => setShowRequeueModal(false)}>
          <div className="ac-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2>{t('requeueTitle', { label })}</h2>
            <p className="ac-muted">{t('requeueText')}</p>
            <select value={requeueService} onChange={(e) => setRequeueService(e.target.value)} autoFocus>
              {services.filter(isLeaf).map(s => <option key={s.serviceCode} value={s.serviceCode}>{getServiceName(s.serviceCode)}</option>)}
            </select>
            {requeueService && Number(requeueService) !== Number(currentTicket.serviceID) && (
              <p className="ac-note-info">{t('serviceChange', { from: getServiceName(currentTicket.serviceID), to: getServiceName(Number(requeueService)) })}</p>
            )}
            <div className="ac-dialog-actions">
              <button type="button" className="btn" onClick={() => setShowRequeueModal(false)} disabled={loading}>{t('cancel')}</button>
              <button type="button" className="btn btn-primary" onClick={handleRequeue} disabled={loading || !requeueService}>{t('confirmRequeue')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AgentCaller;
