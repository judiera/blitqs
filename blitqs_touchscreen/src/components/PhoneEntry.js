import React, { useEffect, useRef } from 'react';
import { getTranslation } from '../translations';
import { Icon, ServiceGlyph, accentForService } from './Icons';
import api from '../api';

export const PHONE_MIN_DIGITS = 8;
export const PHONE_MAX_DIGITS = 15;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];

/** "0341234567" -> "034 12 345 67" (Madagascar style), other lengths in groups of 3. */
export const formatPhone = (v) => {
  if (v.length === 10 && v.startsWith('0')) return `${v.slice(0, 3)} ${v.slice(3, 5)} ${v.slice(5, 8)} ${v.slice(8)}`;
  return v.replace(/(\d{3})(?=\d)/g, '$1 ');
};

/**
 * Optional SMS notification (backend helpers/smsNotifier.js): the customer types a phone number
 * and gets a text message when the turn is near and when called. The ticket or token stays the
 * reference; "No text message" takes the ticket without a number.
 * Keypad on screen, or a USB keyboard (digits, Backspace, Enter).
 */
const PhoneEntry = ({ service, getTitle, value, onChange, onValidate, onSkip, onCancel, language, busy, error, validateLabel }) => {
  const t = (key) => getTranslation(language, key);
  const valid = value.length >= PHONE_MIN_DIGITS;
  const stateRef = useRef({});
  stateRef.current = { value, busy, valid, onChange, onValidate };

  const press = (key) => {
    const { value: v, busy: b, onChange: change } = stateRef.current;
    if (b) return;
    if (key === 'clear') change('');
    else if (key === 'back') change(v.slice(0, -1));
    else if (v.length < PHONE_MAX_DIGITS) change(v + key);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
      if (e.key === 'Enter' && tag === 'BUTTON') return;
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('back');
      else if (e.key === 'Delete') press('clear');
      else if (e.key === 'Enter' && stateRef.current.valid && !stateRef.current.busy) stateRef.current.onValidate();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="ts-confirm ts-token ts-phone">
      <div className="ts-confirm-card ts-token-card" style={{ '--tile-accent': accentForService(service) }}>
        <div className="ts-token-side">
          <div className="ts-token-service">
            <span className="ts-token-icon">
              <ServiceGlyph service={service} apiBase={api.defaults.baseURL} size={36} strokeWidth={1.8} />
            </span>
            <span className="ts-token-service-name">{getTitle(service)}</span>
          </div>

          <label className="ts-confirm-kicker" htmlFor="ts-phone-display">{t('smsTitle')}</label>
          <output
            id="ts-phone-display"
            className={`ts-token-display ts-phone-display ${error ? 'is-error' : ''} ${value ? '' : 'is-empty'}`}
            aria-live="polite"
          >
            {value ? formatPhone(value) : '– – –'}
          </output>
          {error
            ? <div className="ts-token-error" role="alert"><Icon name="alert" size={24} strokeWidth={2} /><span>{error}</span></div>
            : <div className="ts-token-hint">{t('smsHint')}</div>}
        </div>

        <div className="ts-token-side">
          <div className="ts-token-pad" role="group" aria-label={t('smsTitle')}>
            {KEYS.map(k => (
              <button
                key={k}
                type="button"
                className={`ts-token-key ${k.length > 1 ? 'is-action' : ''}`}
                disabled={busy || (k === 'back' && !value) || (k === 'clear' && !value)}
                onClick={() => press(k)}
                aria-label={k === 'back' ? t('tokenBackspace') : k === 'clear' ? t('tokenClear') : k}
              >
                {k === 'back' ? <Icon name="arrowLeft" size={34} strokeWidth={2.2} /> : k === 'clear' ? 'C' : k}
              </button>
            ))}
          </div>

          <div className="ts-confirm-actions">
            <button className="ts-btn ts-btn-primary" onClick={onValidate} disabled={busy || !valid}>
              {busy ? <span className="ts-spinner" aria-hidden="true" /> : <Icon name="check" size={30} strokeWidth={2.4} />}
              {validateLabel || t('validate')}
            </button>
            <button className="ts-btn ts-btn-secondary" onClick={onSkip} disabled={busy}>
              {t('smsSkip')}
            </button>
            <button className="ts-btn ts-btn-ghost" onClick={onCancel} disabled={busy}>
              {t('cancel')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PhoneEntry;
