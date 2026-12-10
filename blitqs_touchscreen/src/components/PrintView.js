import React, { useEffect, useRef, useState } from 'react';
import { printTicket } from '../api';
import { getTranslation } from '../translations';
import { Icon, accentForService } from './Icons';

const LOCALES = { fr: 'fr-FR', mg: 'fr-FR', en: 'en-GB' };

// How long the number stays on screen before returning home
const MIN_DISPLAY_MS = 8000;
const FAILED_DISPLAY_MS = 25000;
// Token mode: nothing to take, the reception agent goes on with the next customer
const TOKEN_DISPLAY_MS = 4000;

/** Ticket mode: print and show the number. Token mode (tokenMode): only confirm the token. */
const PrintView = ({ ticket, service, getTitle, onFinish, language, prefs, tokenMode = false }) => {
  const t = (key) => getTranslation(language, key);
  const autoCloseDelay = (parseInt(prefs?.ticketAutoCloseDelay || '5', 10) || 5) * 1000;
  const paperWidth = prefs?.ticketPaperWidth || '88';
  const autoPrintEnabled = prefs?.ticketAutoPrint !== 'false';

  // 'printing' | 'printed' | 'failed' | 'shown' (auto print off) | 'token' (token mode)
  const [phase, setPhase] = useState(tokenMode ? 'token' : autoPrintEnabled ? 'printing' : 'shown');
  const [deadline, setDeadline] = useState(null);
  const [now, setNow] = useState(Date.now());
  const started = useRef(false);
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;

  const number = String(ticket.label || ticket.ticketNumber || ticket.number || ''); // label: with the service prefix ("A12")
  const serviceTitle = service ? getTitle(service) : '';
  const issuedAt = useRef(new Date()).current;
  const locale = LOCALES[language] || 'fr-FR';

  // Print once, then schedule the return to the home screen
  useEffect(() => {
    if (started.current) return;
    started.current = true;

    if (tokenMode) {
      setDeadline(Date.now() + TOKEN_DISPLAY_MS);
      return;
    }

    if (!autoPrintEnabled) {
      setDeadline(Date.now() + Math.max(autoCloseDelay, MIN_DISPLAY_MS));
      return;
    }

    printTicket({
      ticketNumber: number,
      company: prefs?.company || '',
      location: prefs?.location || '',
      serviceTitle,
      language,
      paperWidth,
      printerName: prefs?.ticketPrinterName || '',
      ticketShowCompany: prefs?.ticketShowCompany,
      ticketShowSite: prefs?.ticketShowSite,
      ticketShowDateTime: prefs?.ticketShowDateTime,
      ticketShowTitle: prefs?.ticketShowTitle,
      ticketShowNumber: prefs?.ticketShowNumber,
      ticketShowService: prefs?.ticketShowService,
      ticketShowThanks: prefs?.ticketShowThanks,
      ticketThanksText: prefs?.ticketThanksText,
    })
      .then(() => {
        setPhase('printed');
        setDeadline(Date.now() + Math.max(autoCloseDelay, MIN_DISPLAY_MS));
      })
      .catch((error) => {
        console.error('Print service error:', error);
        setPhase('failed');
        setDeadline(Date.now() + FAILED_DISPLAY_MS);
      });
  }, []); // run once per ticket (guarded by `started`)

  // Countdown
  useEffect(() => {
    if (!deadline) return undefined;
    const id = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= deadline) {
        clearInterval(id);
        finishRef.current();
      }
    }, 250);
    return () => clearInterval(id);
  }, [deadline]);

  const total = phase === 'failed' ? FAILED_DISPLAY_MS
    : phase === 'token' ? TOKEN_DISPLAY_MS
      : Math.max(autoCloseDelay, MIN_DISPLAY_MS);
  const remainingMs = deadline ? Math.max(0, deadline - now) : total;
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const progress = deadline ? 1 - remainingMs / total : 0;

  const status = {
    printing: { icon: 'printer', text: t('printing'), cls: 'info' },
    printed: { icon: 'check', text: t('printed'), cls: 'ok' },
    shown: { icon: 'check', text: t('printNote'), cls: 'ok' },
    failed: { icon: 'alert', text: t('printFailed'), cls: 'warn' },
    token: { icon: 'check', text: t('tokenDone'), cls: 'ok' },
  }[phase];

  return (
    <>
      <div className="ts-ticket-view">
        <div className="ts-ticket" style={{ '--tile-accent': service ? accentForService(service) : undefined }}>
          <div className="ts-ticket-top">
            <div className="ts-ticket-label">{t(tokenMode ? 'tokenTitle' : 'printTitle')}</div>
            <div className={`ts-ticket-number${number.length > 4 ? ' is-long' : ''}`} aria-live="polite">{number}</div>
            {serviceTitle && <div className="ts-ticket-service">{serviceTitle}</div>}
            <div className="ts-ticket-time">
              {issuedAt.toLocaleDateString(locale, { day: 'numeric', month: 'long' })} ·{' '}
              {issuedAt.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
            </div>
          </div>
          <div className="ts-ticket-tear" aria-hidden="true" />
          <div className="ts-ticket-bottom">
            <div className={`ts-ticket-status ${status.cls}`} role="status">
              {phase === 'printing'
                ? <span className="ts-spinner ts-spinner-dark" aria-hidden="true" />
                : <Icon name={status.icon} size={26} strokeWidth={2.2} />}
              <span>{status.text}</span>
            </div>
            {(phase === 'printing' || phase === 'printed') && <div className="ts-ticket-note">{t('printNote')}</div>}
            {ticket.sms && (
              <div className="ts-ticket-sms ok"><Icon name="phone" size={22} strokeWidth={2} /><span>{t('smsOk')}</span></div>
            )}
            {!ticket.sms && ticket.smsError && (
              <div className="ts-ticket-sms warn"><Icon name="alert" size={22} strokeWidth={2} /><span>{t('smsInvalid')}</span></div>
            )}
          </div>
        </div>

        <div className="ts-ticket-footer">
          <button className="ts-btn ts-btn-primary ts-btn-wide" onClick={() => finishRef.current()}>
            {t('done')}
          </button>
          <div className="ts-countdown">
            <div className="ts-countdown-bar" style={{ transform: `scaleX(${1 - progress})` }} />
          </div>
          <div className="ts-countdown-text">{t('returningIn').replace('{s}', secondsLeft)}</div>
        </div>
      </div>

      {/* Paper layout, only used when printing from the browser (@media print) */}
      {!tokenMode && (
        <div className={`ts-print ts-print-${paperWidth}mm`} aria-hidden="true">
          <div className="ts-print-card">
            {prefs?.ticketShowCompany !== 'false' && <div className="ts-print-company">{prefs?.company || ''}</div>}
            {prefs?.ticketShowSite !== 'false' && <div className="ts-print-site">{prefs?.location || ''}</div>}
            {prefs?.ticketShowDateTime !== 'false' && (
              <div className="ts-print-datetime">
                {issuedAt.toLocaleDateString(locale)} {issuedAt.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
              </div>
            )}
            {prefs?.ticketShowTitle !== 'false' && <div className="ts-print-title">{t('printTitle')}</div>}
            {prefs?.ticketShowNumber !== 'false' && <div className="ts-print-number">{number}</div>}
            {prefs?.ticketShowService !== 'false' && <div className="ts-print-service">{serviceTitle}</div>}
            {prefs?.ticketShowThanks !== 'false' && (
              <div className="ts-print-thanks">{prefs?.ticketThanksText || t('printNote')}</div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default PrintView;
