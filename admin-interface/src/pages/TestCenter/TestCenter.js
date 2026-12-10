import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api, { decodeToken, getToken } from '../../api';
import './TestCenter.css';
import { ticketLabel } from '../../utils/ticketLabel';

/*
 * Test Center: check every component of the system and simulate the customer journey
 * (issue a ticket, call it on the display, voice, printer, emergency alert) without
 * needing the kiosk or an agent at a counter.
 * Test tickets are real tickets marked "[TEST]"; "Clean up" cancels them.
 */

const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
const VOICE_URL = process.env.REACT_APP_VOICE_URL || `http://${host}:3100`;
const PRINT_URL = process.env.REACT_APP_PRINT_SERVICE_URL || `http://${host}:3101`;
const TEST_IDS_KEY = 'testCenterTicketIds';
const STATUS = { NEW: 0, ASSIGNED: 1, CLOSED: 4, CANCELLED: 5 };

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const errText = (err) => err?.response?.data?.error || err?.response?.data?.message || err?.message || String(err);
const titleOf = (s) => s.title_fr || s.title_en || s.title_mg || s.description || `Service #${s.serviceCode}`;

/** fetch() with a timeout, for services outside the backend. */
async function fetchJson(url, options = {}, timeoutMs = 4000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) throw new Error((data && data.error) || `HTTP ${res.status}`);
    return data;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error(`No answer after ${timeoutMs / 1000}s`);
    if (err instanceof TypeError) throw new Error('Not reachable (service stopped or blocked)');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

const HEALTH_ITEMS = [
  { key: 'backend', label: 'Backend API', hint: 'port 3000' },
  { key: 'database', label: 'Database', hint: 'through the API' },
  { key: 'voice', label: 'Voice service', hint: 'port 3100' },
  { key: 'printer', label: 'Printer service', hint: 'port 3101' },
  { key: 'touchscreen', label: 'Kiosk app', hint: 'port 3003' },
  { key: 'screen', label: 'Display app', hint: 'port 3004' },
  { key: 'screens', label: 'Screens connected', hint: 'live display browsers' },
];

const TestCenter = () => {
  const me = useMemo(() => decodeToken(getToken()) || {}, []);
  const [log, setLog] = useState([]);
  const [health, setHealth] = useState({});
  const [checking, setChecking] = useState(false);

  const [services, setServices] = useState([]);
  const [counters, setCounters] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [screens, setScreens] = useState([]);
  const [prefs, setPrefs] = useState({});

  // Ticket flow
  const [serviceID, setServiceID] = useState('');
  const [counterID, setCounterID] = useState('');
  const [screenId, setScreenId] = useState('');
  const [alsoPrint, setAlsoPrint] = useState(false);
  const [ticket, setTicket] = useState(null);
  const [busy, setBusy] = useState('');
  const [burstCount, setBurstCount] = useState(5);
  const [testIds, setTestIds] = useState(() => {
    try { return JSON.parse(localStorage.getItem(TEST_IDS_KEY) || '[]'); } catch { return []; }
  });

  // Voice / printer / alerts
  const [voiceText, setVoiceText] = useState('Ticket numéro 42, guichet 1');
  const [voiceLang, setVoiceLang] = useState('fr');
  const [printerName, setPrinterName] = useState('');
  const [paperWidth, setPaperWidth] = useState('88');
  const [alertId, setAlertId] = useState('');
  const audioRef = useRef(null);

  useEffect(() => { localStorage.setItem(TEST_IDS_KEY, JSON.stringify(testIds)); }, [testIds]);

  // ------------------------------------------------------------------ log
  const addLog = useCallback((area, action, ok, detail = '', ms = null) => {
    setLog(prev => [{ id: `${Date.now()}-${Math.random()}`, at: new Date(), area, action, ok, detail, ms }, ...prev].slice(0, 200));
  }, []);

  /** Run one test step: time it, log the outcome, return the result (or null on failure). */
  const step = useCallback(async (area, action, fn, describe) => {
    const t0 = performance.now();
    try {
      const result = await fn();
      addLog(area, action, true, describe ? describe(result) : '', Math.round(performance.now() - t0));
      return result;
    } catch (err) {
      addLog(area, action, false, errText(err), Math.round(performance.now() - t0));
      return null;
    }
  }, [addLog]);

  // ------------------------------------------------------------------ data
  const loadData = useCallback(async () => {
    const [svc, ctr, alr, prf] = await Promise.allSettled([
      api.get('/services'),
      api.get('/counters', { params: { active: 1 } }),
      api.get('/emergencyInfo'),
      api.get('/sitepreferences'),
    ]);
    if (svc.status === 'fulfilled') setServices((svc.value.data || []).filter(s => s.hasChild !== 'yes' && s.hasChild !== true));
    if (ctr.status === 'fulfilled') setCounters(ctr.value.data || []);
    if (alr.status === 'fulfilled') setAlerts(alr.value.data || []);
    if (prf.status === 'fulfilled') {
      const p = prf.value.data || {};
      setPrefs(p);
      setPrinterName(p.touchscreen_ticketPrinterName || '');
      setPaperWidth(String(p.touchscreen_ticketPaperWidth || '88'));
    }
  }, []);

  // ------------------------------------------------------------------ health
  const runHealth = useCallback(async () => {
    setChecking(true);
    const set = (key, value) => setHealth(h => ({ ...h, [key]: value }));
    HEALTH_ITEMS.forEach(i => set(i.key, { state: 'checking' }));
    const timed = async (fn) => {
      const t0 = performance.now();
      const value = await fn();
      return { value, ms: Math.round(performance.now() - t0) };
    };

    const checks = [
      (async () => {
        try {
          const { value, ms } = await timed(() => api.get('/system/status', { timeout: 5000 }));
          const st = value.data || {};
          set('backend', { state: 'ok', ms, detail: 'Responding' });
          ['touchscreen', 'screen'].forEach(k => set(k, st[k]?.running
            ? { state: 'ok', detail: `Listening on ${st[k].port}` }
            : { state: 'fail', detail: `Nothing on port ${st[k]?.port ?? '?'}` }));
        } catch (err) {
          set('backend', { state: 'fail', detail: errText(err) });
          ['touchscreen', 'screen'].forEach(k => set(k, { state: 'unknown', detail: 'Backend needed to check' }));
        }
      })(),
      (async () => {
        try {
          const { value, ms } = await timed(() => api.get('/counters', { timeout: 5000 }));
          set('database', { state: 'ok', ms, detail: `Query OK (${(value.data || []).length} counters)` });
        } catch (err) {
          set('database', { state: 'fail', detail: errText(err) });
        }
      })(),
      (async () => {
        try {
          const { ms } = await timed(() => fetchJson(`${VOICE_URL}/health`));
          set('voice', { state: 'ok', ms, detail: 'Healthy' });
        } catch (err) {
          set('voice', { state: 'fail', detail: err.message });
        }
      })(),
      (async () => {
        try {
          const { ms } = await timed(() => fetchJson(`${PRINT_URL}/health`));
          set('printer', { state: 'ok', ms, detail: 'Healthy (printer itself not tested)' });
        } catch (err) {
          set('printer', { state: 'fail', detail: err.message });
        }
      })(),
      (async () => {
        try {
          const res = await api.get('/system/connected-screens', { timeout: 5000 });
          const list = res.data?.screens || res.data || [];
          setScreens(Array.isArray(list) ? list : []);
          const n = Array.isArray(list) ? list.length : 0;
          set('screens', n ? { state: 'ok', detail: `${n} connected` } : { state: 'warn', detail: 'No display browser connected' });
        } catch (err) {
          set('screens', { state: 'unknown', detail: errText(err) });
        }
      })(),
    ];
    await Promise.all(checks);
    setChecking(false);
  }, []);

  useEffect(() => {
    loadData();
    runHealth();
  }, [loadData, runHealth]);

  // Health summary goes to the log once a run finishes
  const prevChecking = useRef(false);
  useEffect(() => {
    if (prevChecking.current && !checking) {
      const failed = HEALTH_ITEMS.filter(i => health[i.key]?.state === 'fail').map(i => i.label);
      addLog('Health', 'Check all components', failed.length === 0, failed.length ? `Failing: ${failed.join(', ')}` : 'All components respond');
    }
    prevChecking.current = checking;
  }, [checking, health, addLog]);

  // ------------------------------------------------------------------ ticket flow
  const service = services.find(s => String(s.serviceCode) === String(serviceID));
  const counter = counters.find(c => String(c.id) === String(counterID));
  const counterName = counter?.name || 'Test';

  useEffect(() => {
    if (!serviceID && services.length) setServiceID(String(services[0].serviceCode));
  }, [services, serviceID]);
  useEffect(() => {
    if (!counterID && counters.length) setCounterID(String(counters[0].id));
  }, [counters, counterID]);
  useEffect(() => {
    if (counter) setScreenId(counter.screenID || '');
  }, [counter]);

  const rememberTest = (id) => setTestIds(ids => (ids.includes(id) ? ids : [...ids, id]));

  const printTicketFor = (t, label = 'Print ticket') => step('Printer', label, async () => {
    const data = await fetchJson(`${PRINT_URL}/print/ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticketNumber: ticketLabel(t),
        company: prefs.company || '',
        location: prefs.location || '',
        serviceTitle: service ? titleOf(service) : '',
        language: 'fr',
        paperWidth,
        printerName,
        ticketShowCompany: prefs.touchscreen_ticketShowCompany,
        ticketShowSite: prefs.touchscreen_ticketShowSite,
        ticketShowDateTime: prefs.touchscreen_ticketShowDateTime,
        ticketShowTitle: prefs.touchscreen_ticketShowTitle,
        ticketShowNumber: prefs.touchscreen_ticketShowNumber,
        ticketShowService: prefs.touchscreen_ticketShowService,
        ticketShowThanks: prefs.touchscreen_ticketShowThanks,
        ticketThanksText: prefs.touchscreen_ticketThanksText,
      }),
    }, 15000);
    return data;
  }, (d) => `Sent to ${d?.printerName || 'default printer'} (${d?.paperWidth || paperWidth} mm)`);

  const issueTicket = async () => {
    if (!service) return null;
    setBusy('issue');
    const created = await step('Ticket', 'Issue ticket (as the kiosk)', async () => {
      const res = await api.post('/tickets', { serviceID: service.serviceCode });
      const t = res.data;
      rememberTest(t.id);
      await api.put(`/tickets/${t.id}`, { notes: '[TEST] Test Center' }).catch(() => {});
      return t;
    }, (t) => `Ticket ${ticketLabel(t)} for ${titleOf(service)}`);
    if (created) {
      setTicket({ ...created, phase: 'waiting' });
      if (alsoPrint) await printTicketFor(created);
    }
    setBusy('');
    return created;
  };

  const callTicket = async (t = ticket, recall = false) => {
    if (!t) return null;
    setBusy('call');
    const called = await step('Display', recall ? 'Recall ticket' : 'Call ticket on the display', async () => {
      if (!recall) {
        await api.put(`/tickets/${t.id}/assign`, { statusID: STATUS.ASSIGNED, counterName, agentID: me.agentID });
      }
      const res = await api.put('/tickets/call', { ticketID: t.id, screenId: screenId === '' ? undefined : screenId });
      return res.data;
    }, () => `Ticket ${ticketLabel(t)} → ${counterName}${screenId !== '' ? ` (screen ${screenId})` : ' (all screens)'}`);
    if (called) setTicket(prev => ({ ...(prev || t), ...called, phase: 'called' }));
    setBusy('');
    return called;
  };

  const finishTicket = async (t = ticket) => {
    if (!t) return;
    setBusy('finish');
    const done = await step('Ticket', 'Finish test ticket', async () => {
      await api.put('/tickets/changeStatus', { ticketID: t.id, newStatusID: STATUS.CANCELLED });
      return true;
    }, () => `Ticket ${ticketLabel(t)} cancelled (kept out of statistics)`);
    if (done) {
      setTicket(prev => (prev ? { ...prev, phase: 'done' } : prev));
      setTestIds(ids => ids.filter(id => id !== t.id));
    }
    setBusy('');
  };

  const runScenario = async () => {
    setBusy('scenario');
    addLog('Scenario', 'Full journey started', true, `${service ? titleOf(service) : '?'} → ${counterName}`);
    const t = await issueTicket();
    if (!t) { setBusy(''); return; }
    setBusy('scenario');
    await sleep(1500);
    const called = await callTicket(t);
    setBusy('scenario');
    if (called) {
      await sleep(8000);
      await finishTicket(t);
    }
    addLog('Scenario', 'Full journey finished', !!called, called ? 'Check the display: the call should have appeared with its chime' : 'Stopped at the call step');
    setBusy('');
  };

  const burst = async () => {
    if (!service) return;
    const n = Math.max(1, Math.min(50, Number(burstCount) || 1));
    setBusy('burst');
    let ok = 0;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      try {
        const res = await api.post('/tickets', { serviceID: service.serviceCode });
        rememberTest(res.data.id);
        await api.put(`/tickets/${res.data.id}`, { notes: '[TEST] Test Center' }).catch(() => {});
        ok++;
      } catch { /* counted below */ }
    }
    addLog('Ticket', `Fill the queue (${n} tickets)`, ok === n, `${ok}/${n} created for ${titleOf(service)}`, Math.round(performance.now() - t0));
    setBusy('');
  };

  const cleanUp = async () => {
    if (!testIds.length) return;
    setBusy('clean');
    let ok = 0;
    const left = [];
    for (const id of testIds) {
      try {
        await api.put('/tickets/changeStatus', { ticketID: id, newStatusID: STATUS.CANCELLED });
        ok++;
      } catch (err) {
        if (err?.response?.status !== 404) left.push(id);
      }
    }
    setTestIds(left);
    setTicket(null);
    addLog('Ticket', 'Clean up test tickets', left.length === 0, `${ok} cancelled${left.length ? `, ${left.length} failed` : ''}`);
    setBusy('');
  };

  // ------------------------------------------------------------------ voice
  const playVoice = () => {
    const url = `${VOICE_URL}/voice/speak?text=${encodeURIComponent(voiceText)}&lang=${voiceLang}`;
    const t0 = performance.now();
    if (audioRef.current) audioRef.current.pause();
    const audio = new Audio(url);
    audioRef.current = audio;
    setBusy('voice');
    // The voice service generates the whole sentence before sending it: this can take several seconds
    const giveUp = setTimeout(() => {
      audio.pause();
      addLog('Voice', 'Speak on this computer', false, 'No audio after 30 s', 30000);
      setBusy(b => (b === 'voice' ? '' : b));
    }, 30000);
    audio.addEventListener('playing', () => {
      clearTimeout(giveUp);
      const ms = Math.round(performance.now() - t0);
      addLog('Voice', 'Speak on this computer', true,
        `"${voiceText}" (${voiceLang})${ms > 3000 ? ' · slow: the display will announce calls late' : ''}`, ms);
    }, { once: true });
    audio.addEventListener('ended', () => setBusy(b => (b === 'voice' ? '' : b)), { once: true });
    audio.addEventListener('error', () => {
      clearTimeout(giveUp);
      addLog('Voice', 'Speak on this computer', false, 'The voice service did not return audio', Math.round(performance.now() - t0));
      setBusy('');
    }, { once: true });
    audio.play().catch(err => {
      addLog('Voice', 'Speak on this computer', false, errText(err));
      setBusy('');
    });
  };

  const playChime = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      [[880, 0], [660, 0.28]].forEach(([freq, at]) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = freq;
        osc.type = 'sine';
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
        gain.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.6);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + at);
        osc.stop(ctx.currentTime + at + 0.65);
      });
      setTimeout(() => ctx.close(), 1200);
      addLog('Voice', 'Chime on this computer', true, 'You should hear two tones');
    } catch (err) {
      addLog('Voice', 'Chime on this computer', false, errText(err));
    }
  };

  // ------------------------------------------------------------------ alerts
  const triggerAlert = async () => {
    if (!alertId) return;
    setBusy('alert');
    await step('Display', 'Trigger emergency alert', async () => (await api.post(`/emergencyInfo/${alertId}/trigger`)).data,
      (d) => `Sent to ${d?.clientCount ?? 0} connected screen(s)`);
    setBusy('');
  };

  const dismissAlert = async () => {
    setBusy('alert');
    await step('Display', 'Dismiss emergency alert', async () => (await api.post('/emergencyInfo/dismiss')).data,
      (d) => `Sent to ${d?.clientCount ?? 0} connected screen(s)`);
    setBusy('');
  };

  // ------------------------------------------------------------------ render
  const healthSummary = useMemo(() => {
    const states = HEALTH_ITEMS.map(i => health[i.key]?.state);
    return {
      ok: states.filter(s => s === 'ok').length,
      fail: states.filter(s => s === 'fail').length,
    };
  }, [health]);

  const phaseLabel = { waiting: 'Waiting in queue', called: 'Called on the display', done: 'Finished' };

  return (
    <div className="page tc-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Test Center</h1>
          <p className="page-subtitle">Check every component and simulate a customer journey without the kiosk or an agent.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" disabled={checking} onClick={runHealth}>
            {checking ? 'Checking…' : 'Run all checks'}
          </button>
        </div>
      </div>

      <div className="tc-layout">
        <div className="tc-main">
          {/* Health */}
          <section className="card tc-card">
            <header className="tc-card-head">
              <h2>Health</h2>
              <span className={`tc-summary ${healthSummary.fail ? 'is-fail' : 'is-ok'}`}>
                {checking ? 'Checking…' : healthSummary.fail ? `${healthSummary.fail} problem(s)` : `${healthSummary.ok}/${HEALTH_ITEMS.length} OK`}
              </span>
            </header>
            <div className="tc-health">
              {HEALTH_ITEMS.map(item => {
                const h = health[item.key] || { state: 'unknown' };
                return (
                  <div key={item.key} className={`tc-tile is-${h.state}`}>
                    <span className="tc-dot" aria-hidden="true" />
                    <div className="tc-tile-text">
                      <strong>{item.label}</strong>
                      <span>{h.state === 'checking' ? 'Checking…' : h.detail || item.hint}</span>
                    </div>
                    {h.ms != null && <span className="tc-ms">{h.ms} ms</span>}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Ticket journey */}
          <section className="card tc-card">
            <header className="tc-card-head">
              <h2>Customer journey</h2>
              <span className="tc-muted">Real tickets marked [TEST], cancelled at the end</span>
            </header>
            <div className="tc-form-row">
              <label className="tc-field">
                <span className="form-label">Service</span>
                <select className="form-select" value={serviceID} onChange={(e) => setServiceID(e.target.value)}>
                  {services.map(s => <option key={s.serviceCode} value={s.serviceCode}>{titleOf(s)}</option>)}
                </select>
              </label>
              <label className="tc-field">
                <span className="form-label">Counter</span>
                <select className="form-select" value={counterID} onChange={(e) => setCounterID(e.target.value)}>
                  {!counters.length && <option value="">No active counter</option>}
                  {counters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="tc-field tc-field-sm">
                <span className="form-label">Screen</span>
                <input className="form-input" type="number" min="0" placeholder="All" value={screenId} onChange={(e) => setScreenId(e.target.value)} />
              </label>
            </div>
            <label className="tc-check">
              <input type="checkbox" checked={alsoPrint} onChange={(e) => setAlsoPrint(e.target.checked)} />
              Also print the ticket on the kiosk printer
            </label>

            <div className="tc-steps">
              <button type="button" className="btn" disabled={!!busy || !service} onClick={issueTicket}>1 · Issue ticket</button>
              <span className="tc-arrow" aria-hidden="true">→</span>
              <button type="button" className="btn" disabled={!!busy || !ticket || ticket.phase !== 'waiting'} onClick={() => callTicket()}>2 · Call on display</button>
              <button type="button" className="btn btn-ghost" disabled={!!busy || !ticket || ticket.phase !== 'called'} onClick={() => callTicket(ticket, true)}>Recall</button>
              <span className="tc-arrow" aria-hidden="true">→</span>
              <button type="button" className="btn" disabled={!!busy || !ticket || ticket.phase === 'done'} onClick={() => finishTicket()}>3 · Finish</button>
              <div className="tc-spacer" />
              <button type="button" className="btn btn-primary" disabled={!!busy || !service} onClick={runScenario}>
                {busy === 'scenario' ? 'Running…' : '▶ Run full journey'}
              </button>
            </div>

            {ticket && (
              <div className={`tc-ticket is-${ticket.phase}`}>
                <div className="tc-ticket-number">{ticketLabel(ticket)}</div>
                <div>
                  <strong>{phaseLabel[ticket.phase]}</strong>
                  <div className="tc-muted">
                    {service ? titleOf(service) : ''}{ticket.phase !== 'waiting' ? ` · ${counterName}` : ''} · id {ticket.id}
                  </div>
                </div>
              </div>
            )}

            <div className="tc-subsection">
              <div className="tc-inline">
                <span>Fill the queue with</span>
                <input className="form-input tc-num" type="number" min="1" max="50" value={burstCount} onChange={(e) => setBurstCount(e.target.value)} />
                <span>waiting tickets</span>
                <button type="button" className="btn" disabled={!!busy || !service} onClick={burst}>{busy === 'burst' ? 'Creating…' : 'Create'}</button>
              </div>
              <div className="tc-inline">
                <span className="tc-muted">{testIds.length} test ticket(s) still open</span>
                <button type="button" className="btn btn-ghost" disabled={!!busy || !testIds.length} onClick={cleanUp}>
                  {busy === 'clean' ? 'Cleaning…' : 'Clean up test tickets'}
                </button>
              </div>
            </div>
          </section>

          <div className="tc-grid">
            {/* Voice */}
            <section className="card tc-card">
              <header className="tc-card-head"><h2>Voice &amp; sound</h2></header>
              <label className="tc-field">
                <span className="form-label">Text</span>
                <input className="form-input" value={voiceText} onChange={(e) => setVoiceText(e.target.value)} />
              </label>
              <div className="tc-inline">
                <select className="form-select tc-lang" value={voiceLang} onChange={(e) => setVoiceLang(e.target.value)}>
                  <option value="fr">Français</option>
                  <option value="mg">Malagasy</option>
                  <option value="en">English</option>
                </select>
                <button type="button" className="btn btn-primary" disabled={busy === 'voice' || !voiceText.trim()} onClick={playVoice}>
                  {busy === 'voice' ? 'Generating / speaking…' : 'Speak'}
                </button>
                <button type="button" className="btn" onClick={playChime}>Chime</button>
              </div>
              <p className="tc-help">Plays on this computer. The display plays the same sounds when a ticket is called.</p>
            </section>

            {/* Printer */}
            <section className="card tc-card">
              <header className="tc-card-head"><h2>Ticket printer</h2></header>
              <label className="tc-field">
                <span className="form-label">Printer</span>
                <input className="form-input" placeholder="Windows default printer" value={printerName} onChange={(e) => setPrinterName(e.target.value)} />
              </label>
              <div className="tc-inline">
                <select className="form-select tc-lang" value={paperWidth} onChange={(e) => setPaperWidth(e.target.value)}>
                  <option value="88">88 mm paper</option>
                  <option value="58">58 mm paper</option>
                </select>
                <button type="button" className="btn btn-primary" disabled={busy === 'print'}
                  onClick={async () => { setBusy('print'); await printTicketFor({ number: 'TEST' }, 'Print test ticket'); setBusy(''); }}>
                  {busy === 'print' ? 'Printing…' : 'Print test ticket'}
                </button>
              </div>
              <p className="tc-help">Uses the kiosk ticket settings from Preferences. Prints a ticket numbered “TEST”.</p>
            </section>

            {/* Display & alerts */}
            <section className="card tc-card">
              <header className="tc-card-head">
                <h2>Display &amp; alerts</h2>
                <span className="tc-muted">{screens.length} screen(s) connected</span>
              </header>
              {screens.length > 0 && (
                <ul className="tc-screens">
                  {screens.map((s, i) => (
                    <li key={`${s.ip}-${s.connectedAt}`}>
                      <span className="tc-dot is-ok" aria-hidden="true" />
                      Display {i + 1}
                      <span className="tc-muted"> · {String(s.ip || 'unknown').replace(/^::ffff:/, '')} · connected {Math.max(1, Math.round((s.connectedDurationSec || 0) / 60))} min</span>
                    </li>
                  ))}
                </ul>
              )}
              <label className="tc-field">
                <span className="form-label">Emergency alert</span>
                <select className="form-select" value={alertId} onChange={(e) => setAlertId(e.target.value)}>
                  <option value="">{alerts.length ? 'Choose an alert…' : 'No alert defined (Emergency Alerts page)'}</option>
                  {alerts.map(a => <option key={a.id} value={a.id}>{a.title || a.messageFr || `Alert ${a.id}`}{a.enabled === false ? ' (disabled)' : ''}</option>)}
                </select>
              </label>
              <div className="tc-inline">
                <button type="button" className="btn btn-danger" disabled={!alertId || busy === 'alert'} onClick={triggerAlert}>Show on all screens</button>
                <button type="button" className="btn" disabled={busy === 'alert'} onClick={dismissAlert}>Dismiss</button>
              </div>
              <p className="tc-help">Alerts appear on every connected display immediately: warn the branch before testing during opening hours.</p>
            </section>
          </div>
        </div>

        {/* Activity log */}
        <aside className="card tc-log">
          <header className="tc-card-head">
            <h2>Activity</h2>
            <button type="button" className="btn btn-ghost btn-sm" disabled={!log.length} onClick={() => setLog([])}>Clear</button>
          </header>
          {!log.length ? (
            <p className="tc-muted tc-log-empty">Test results appear here.</p>
          ) : (
            <ol className="tc-log-list">
              {log.map(e => (
                <li key={e.id} className={e.ok ? 'is-ok' : 'is-fail'}>
                  <span className="tc-log-icon" aria-hidden="true">{e.ok ? '✓' : '✕'}</span>
                  <div className="tc-log-body">
                    <div className="tc-log-title">
                      <span className="tc-log-area">{e.area}</span> {e.action}
                    </div>
                    {e.detail && <div className="tc-log-detail">{e.detail}</div>}
                  </div>
                  <div className="tc-log-meta">
                    {e.at.toLocaleTimeString('fr-FR')}
                    {e.ms != null && <><br />{e.ms} ms</>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </div>
  );
};

export default TestCenter;
