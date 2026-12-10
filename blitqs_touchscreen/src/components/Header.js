import React, { useEffect, useState } from 'react';
import DropdownMenu from './DropdownMenu';

const LANGUAGES = [
  { code: 'fr', label: 'Français' },
  { code: 'mg', label: 'Malagasy' },
  { code: 'en', label: 'English' },
];

const LOCALES = { fr: 'fr-FR', mg: 'fr-FR', en: 'en-GB' };

const Header = ({ language, onLanguageChange, prefs, loading, onRefreshMenu, lastUpdated, onOpenSettings, onOpenAppearance, onOpenAbout }) => {
  const logo = prefs?.logo || process.env.REACT_APP_LOGO_URL || '/logo.svg';
  const company = prefs?.company || process.env.REACT_APP_COMPANY_NAME || 'BlitQ Solutions';
  const location = prefs?.location || process.env.REACT_APP_LOCATION || '';
  const [now, setNow] = useState(new Date());
  const [logoOk, setLogoOk] = useState(true);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => setLogoOk(true), [logo]);

  const locale = LOCALES[language] || 'fr-FR';

  return (
    <header className="ts-header">
      <div className="ts-brand">
        {logoOk ? (
          <img src={logo} alt="" className="ts-brand-logo" onError={() => setLogoOk(false)} />
        ) : (
          <div className="ts-brand-logo ts-brand-logo-fallback" aria-hidden="true">{company.charAt(0)}</div>
        )}
        <div className="ts-brand-text">
          <div className="ts-brand-name">{company}</div>
          {location && <div className="ts-brand-location">{location}</div>}
        </div>
      </div>

      <div className="ts-header-side">
        <div className="ts-clock" aria-live="off">
          <div className="ts-clock-time">
            {now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
          </div>
          <div className="ts-clock-date">
            {now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
          </div>
        </div>

        <div className="ts-lang-switch" role="group" aria-label="Language">
          {LANGUAGES.map(lang => (
            <button
              key={lang.code}
              className={`ts-lang-option ${language === lang.code ? 'active' : ''}`}
              onClick={() => onLanguageChange(lang.code)}
              aria-pressed={language === lang.code}
            >
              {lang.label}
            </button>
          ))}
        </div>

        <DropdownMenu
          lastUpdated={lastUpdated}
          onRefresh={onRefreshMenu}
          onOpenSettings={onOpenSettings}
          onOpenAppearance={onOpenAppearance}
          onOpenAbout={onOpenAbout}
          loading={loading}
        />
      </div>
    </header>
  );
};

export default Header;
