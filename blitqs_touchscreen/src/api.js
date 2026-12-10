import axios from 'axios';

const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';

const api = axios.create({
  baseURL: process.env.REACT_APP_API_URL || `http://${host}:3000`,
  headers: { 'Content-Type': 'application/json' }
});

const printApi = axios.create({
  baseURL: process.env.REACT_APP_PRINT_SERVICE_URL || `http://${host}:3101`,
  headers: { 'Content-Type': 'application/json' }
});

/** Image path from the preferences -> URL to show (uploaded files are served by the API). */
export const assetUrl = (path) => {
  const p = (path || '').trim();
  return /^\/(branding|gallery)\//.test(p) ? `${api.defaults.baseURL}${p}` : p;
};

export const getServices = async () => {
  const res = await api.get('/services');
  return res.data || [];
};

/**
 * Token mode: pass the number of the pre-printed token handed out (ticket mode: leave it out).
 * phone (optional): SMS notification; the answer says { sms: true } or { smsError } but the
 * ticket is created either way.
 */
export const createTicket = async (serviceID, tokenNumber, { phone, language } = {}) => {
  const body = tokenNumber !== undefined && tokenNumber !== null ? { serviceID, tokenNumber } : { serviceID };
  if (phone) Object.assign(body, { phone, language });
  const res = await api.post('/tickets', body);
  return res.data;
};

/** 'ticket' (the kiosk prints) or 'token' (pre-printed tokens, the number is typed). */
export const getQueueMode = async () => {
  const res = await api.get('/tokens/mode');
  return res.data?.mode === 'token' ? 'token' : 'ticket';
};

/*
 * BlitQS Android app (blitqs_android/): no print service on the tablet. The app prints the page
 * with Android's printing; the page's @media print layout (.ts-print in PrintView) is the ticket.
 * Android shows its print window, so this resolves once the person printed or cancelled.
 */
const androidApp = () => (typeof window !== 'undefined' && window.BlitQSAndroid?.print ? window.BlitQSAndroid : null);
const printPending = new Map();
let printSeq = 0;
if (typeof window !== 'undefined') {
  window.__blitqsPrintDone = (id, ok) => {
    const done = printPending.get(id);
    printPending.delete(id);
    if (done) done(!!ok);
  };
}

const printInApp = (app) => new Promise((resolve, reject) => {
  const id = `ticket-${++printSeq}`;
  printPending.set(id, (ok) => (ok ? resolve({ ok: true }) : reject(new Error('Print cancelled or failed'))));
  try {
    app.print(id);
  } catch (err) {
    printPending.delete(id);
    reject(err);
  }
});

/*
 * BlitQS Windows app (blitqs_windows/): prints the same ticket as the print service, silently, on
 * this PC's printer. window.BlitQSWindows.print(payload) resolves when the ticket is sent.
 */
const windowsApp = () => (typeof window !== 'undefined' && window.BlitQSWindows?.print ? window.BlitQSWindows : null);

export const printTicket = async (payload) => {
  const win = windowsApp();
  if (win) return win.print(payload);
  const app = androidApp();
  if (app) return printInApp(app);
  const res = await printApi.post('/print/ticket', payload);
  return res.data;
};

export default api;
