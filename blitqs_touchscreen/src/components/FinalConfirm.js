import React from 'react';
import { getTranslation } from '../translations';
import { Icon, ServiceGlyph, accentForService } from './Icons';
import api from '../api';

/** onSms (optional SMS notification on): extra button that asks for a phone number first. */
const FinalConfirm = ({ service, getTitle, getDesc, onValidate, onSms, onCancel, language, busy }) => {
  const t = (key) => getTranslation(language, key);
  const desc = getDesc ? getDesc(service) : '';

  return (
    <div className="ts-confirm">
      <div className="ts-confirm-card" style={{ '--tile-accent': accentForService(service) }}>
        <span className="ts-confirm-icon">
          <ServiceGlyph service={service} apiBase={api.defaults.baseURL} size={56} strokeWidth={1.6} />
        </span>
        <div className="ts-confirm-kicker">{t('confirmTitle')}</div>
        <div className="ts-confirm-service">{getTitle(service)}</div>
        {desc && desc !== getTitle(service) && <div className="ts-confirm-desc">{desc}</div>}
        <div className="ts-confirm-question">{t('confirmQuestion')}</div>

        <div className="ts-confirm-actions">
          <button className="ts-btn ts-btn-primary" onClick={onValidate} disabled={busy}>
            {busy ? <span className="ts-spinner" aria-hidden="true" /> : <Icon name="ticket" size={30} strokeWidth={2} />}
            {t('validate')}
          </button>
          {onSms && (
            <button className="ts-btn ts-btn-secondary ts-btn-sms" onClick={onSms} disabled={busy}>
              <Icon name="phone" size={28} strokeWidth={2} />
              {t('smsButton')}
            </button>
          )}
          <button className="ts-btn ts-btn-secondary" onClick={onCancel} disabled={busy}>
            {t('cancel')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default FinalConfirm;
