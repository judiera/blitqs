import React, { useEffect, useRef } from 'react';
import { getTranslation } from '../translations';
import { Icon, ServiceGlyph, accentForService } from './Icons';
import api from '../api';

export const TOKEN_MAX_DIGITS = 6;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];

/**
 * Token mode: the reception agent types the number printed on the token handed to the
 * customer (on-screen keypad, or a USB keyboard / numeric keypad: digits, Backspace, Enter).
 */
const TokenEntry = ({ service, getTitle, value, onChange, onValidate, onSms, onCancel, language, busy, error }) => {
  const t = (key) => getTranslation(language, key);
  const stateRef = useRef({});
  stateRef.current = { value, busy, onChange, onValidate };

  const press = (key) => {
    const { value: v, busy: b, onChange: change } = stateRef.current;
    if (b) return;
    if (key === 'clear') change('');
    else if (key === 'back') change(v.slice(0, -1));
    else if (v.length < TOKEN_MAX_DIGITS) change(v === '0' ? key : v + key);
  };

  // Physical keyboard
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      // Typing in a field (admin login, settings opened over this screen) is not for the token
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
      // Enter on a focused button already clicks it: do not validate twice
      if (e.key === 'Enter' && tag === 'BUTTON') return;
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('back');
      else if (e.key === 'Delete') press('clear');
      else if (e.key === 'Enter' && stateRef.current.value && !stateRef.current.busy) stateRef.current.onValidate();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // press() reads everything through stateRef: one listener for the component's life
  }, []);

  return (
    <div className="ts-confirm ts-token">
      <div className="ts-confirm-card ts-token-card" style={{ '--tile-accent': accentForService(service) }}>
        <div className="ts-token-side">
          <div className="ts-token-service">
            <span className="ts-token-icon">
              <ServiceGlyph service={service} apiBase={api.defaults.baseURL} size={36} strokeWidth={1.8} />
            </span>
            <span className="ts-token-service-name">{getTitle(service)}</span>
          </div>

          <label className="ts-confirm-kicker" htmlFor="ts-token-display">{t('tokenEnterTitle')}</label>
          <output
            id="ts-token-display"
            className={`ts-token-display ${error ? 'is-error' : ''} ${value ? '' : 'is-empty'}`}
            aria-live="polite"
          >
            {value || '–'}
          </output>
          {error
            ? <div className="ts-token-error" role="alert"><Icon name="alert" size={24} strokeWidth={2} /><span>{error}</span></div>
            : <div className="ts-token-hint">{t('tokenEnterHint')}</div>}
        </div>

        <div className="ts-token-side">
          <div className="ts-token-pad" role="group" aria-label={t('tokenEnterTitle')}>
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
            <button className="ts-btn ts-btn-primary" onClick={onValidate} disabled={busy || !value}>
              {busy ? <span className="ts-spinner" aria-hidden="true" /> : <Icon name="check" size={30} strokeWidth={2.4} />}
              {t('tokenValidate')}
            </button>
            {onSms && (
              <button className="ts-btn ts-btn-secondary ts-btn-sms" onClick={onSms} disabled={busy || !value}>
                <Icon name="phone" size={26} strokeWidth={2} />
                {t('smsTokenButton')}
              </button>
            )}
            <button className="ts-btn ts-btn-secondary" onClick={onCancel} disabled={busy}>
              {t('cancel')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TokenEntry;
