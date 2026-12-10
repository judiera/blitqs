import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getServices, createTicket, getQueueMode } from './api';
import { getTranslation } from './translations';
import Header from './components/Header';
import ServiceMenu from './components/ServiceMenu';
import FinalConfirm from './components/FinalConfirm';
import TokenEntry from './components/TokenEntry';
import PhoneEntry from './components/PhoneEntry';
import PrintView from './components/PrintView';
import Settings from './components/Settings';
import AdminLogin from './components/AdminLogin';
import About from './components/About';
import SplashScreen from './components/SplashScreen';
import ThemeEditor from './components/ThemeEditor';
import { Icon } from './components/Icons';
import './styles.css';
import usePreferences from './usePreferences';
import { applyTheme, DEFAULT_THEME } from './theme';

const IDLE_RESET_MS = 45000;
const CACHE_KEY = 'ts_services_cache';
const CACHE_TIME_KEY = 'ts_services_timestamp';
const MODE_KEY = 'ts_queue_mode';
const MODE_REFRESH_MS = 60000;

function App() {
  const [services, setServices] = useState([]);
  const [language, setLanguage] = useState(localStorage.getItem('ticketLanguage') || 'fr');
  const [path, setPath] = useState([]); // breadcrumb of parent services
  const [selectedLeaf, setSelectedLeaf] = useState(null);
  const [ticket, setTicket] = useState(null);
  const [loadingServices, setLoadingServices] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [direction, setDirection] = useState('forward');
  const [lastUpdated, setLastUpdated] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  // Admin session for Settings: memory only, cleared when Settings closes
  const [adminSession, setAdminSession] = useState(null); // { token, expiresAt }
  const [showAbout, setShowAbout] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [showAppearance, setShowAppearance] = useState(false);
  const [previewTheme, setPreviewTheme] = useState(null); // draft shown while the editor is open
  const [afterLogin, setAfterLogin] = useState('settings'); // what the admin login unlocks
  // Queue mode (site preference queueMode): 'ticket' prints, 'token' asks for the token number
  const [queueMode, setQueueMode] = useState(localStorage.getItem(MODE_KEY) === 'token' ? 'token' : 'ticket');
  const [tokenValue, setTokenValue] = useState('');
  const [tokenError, setTokenError] = useState('');
  // Optional SMS notification: phone number step after the confirm screen / token keypad
  const [smsStep, setSmsStep] = useState(false);
  const [phoneValue, setPhoneValue] = useState('');
  const { prefs, loading: prefsLoading, savePreference, reload: reloadPreferences } = usePreferences();

  const theme = (showAppearance && previewTheme) || prefs?.theme || DEFAULT_THEME;

  const t = useCallback((key) => getTranslation(language, key), [language]);

  // ---------- Services ----------

  const loadServices = useCallback(async () => {
    setLoadingServices(true);
    try {
      const data = await getServices();
      const list = Array.isArray(data) ? data : [];
      const timestamp = new Date().toISOString();
      setServices(list);
      setLastUpdated(new Date(timestamp));
      setError('');
      localStorage.setItem(CACHE_KEY, JSON.stringify(list));
      localStorage.setItem(CACHE_TIME_KEY, timestamp);
    } catch (e) {
      setError('errorLoadServices');
    } finally {
      setLoadingServices(false);
    }
  }, []);

  useEffect(() => {
    // Show the cached menu instantly, then refresh it from the server
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || '[]');
      if (Array.isArray(cached) && cached.length) {
        setServices(cached);
        const ts = localStorage.getItem(CACHE_TIME_KEY);
        setLastUpdated(ts ? new Date(ts) : null);
      }
    } catch {
      /* corrupt cache: ignore */
    }
    loadServices();
  }, [loadServices]);

  // ---------- Queue mode ----------

  // Set at the start of the day; re-read on every return home and every minute
  const refreshMode = useCallback(async () => {
    try {
      const mode = await getQueueMode();
      setQueueMode(mode);
      localStorage.setItem(MODE_KEY, mode);
    } catch {
      /* server unreachable: keep the last known mode */
    }
  }, []);

  useEffect(() => {
    refreshMode();
    const timer = setInterval(refreshMode, MODE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [refreshMode]);

  const servicesByParent = useMemo(() => {
    const map = new Map();
    services.forEach(s => {
      const p = s.parent ?? null;
      if (!map.has(p)) map.set(p, []);
      map.get(p).push(s);
    });
    return map;
  }, [services]);

  const currentParent = path.length ? path[path.length - 1].serviceCode : null;
  const currentList = servicesByParent.get(currentParent) || [];

  const getTitle = useCallback(
    (s) => s[`title_${language}`] || s.title_fr || s.title_en || s.description || `Service ${s.serviceCode}`,
    [language]
  );
  const getDesc = useCallback(
    (s) => s[`description_${language}`] || s.description_fr || s.description_en || '',
    [language]
  );

  // ---------- Branding ----------

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // ---------- Navigation ----------

  const goHome = useCallback(() => {
    setDirection('back');
    setTicket(null);
    setSelectedLeaf(null);
    setPath([]);
    setError('');
    setTokenValue('');
    setTokenError('');
    setSmsStep(false);
    setPhoneValue('');
    refreshMode();
  }, [refreshMode]);

  const onSelectService = (s) => {
    setDirection('forward');
    setError('');
    // A service with sub-services is a folder (don't rely only on the stored hasChild flag)
    if (servicesByParent.has(s.serviceCode) || s.hasChild === 'yes') {
      setPath(prev => [...prev, s]);
    } else {
      setSelectedLeaf(s);
    }
  };

  const onBack = () => {
    setDirection('back');
    setError('');
    if (smsStep) {
      setSmsStep(false); // back to the confirm screen / token keypad
    } else if (selectedLeaf) {
      setSelectedLeaf(null);
      setTokenValue('');
      setTokenError('');
    } else {
      setPath(prev => prev.slice(0, -1));
    }
  };

  // phone: optional SMS notification (the ticket is taken even if the number is refused)
  const onValidate = async (phone) => {
    if (!selectedLeaf || creating) return;
    setCreating(true);
    setError('');
    try {
      // serviceCode is the service primary key
      const created = await createTicket(selectedLeaf.serviceCode, undefined, typeof phone === 'string' ? { phone, language } : {});
      if (!created || !created.id) throw new Error('Invalid ticket response');
      setDirection('forward');
      setSmsStep(false);
      setPhoneValue('');
      setTicket(created);
    } catch (e) {
      console.error('Ticket creation error:', e);
      if (e.response?.data?.code === 'TOKEN_REQUIRED') {
        // Switched to token mode meanwhile: the keypad replaces this screen
        refreshMode();
        setError('tokenModeChanged');
      } else {
        setError('errorCreateTicket');
      }
    } finally {
      setCreating(false);
    }
  };

  const onValidateToken = async (phone) => {
    if (!selectedLeaf || creating || !tokenValue) return;
    setCreating(true);
    setError('');
    setTokenError('');
    const n = String(Number(tokenValue));
    try {
      const created = await createTicket(selectedLeaf.serviceCode, tokenValue, typeof phone === 'string' ? { phone, language } : {});
      if (!created || !created.id) throw new Error('Invalid ticket response');
      setDirection('forward');
      setSmsStep(false);
      setPhoneValue('');
      setTicket(created);
      setTokenValue('');
    } catch (e) {
      console.error('Token ticket creation error:', e);
      const data = e.response?.data || {};
      setSmsStep(false); // token errors show on the token keypad
      if (data.code === 'TOKEN_UNKNOWN') setTokenError(t('tokenUnknown').replace('{n}', n));
      else if (data.code === 'TOKEN_INACTIVE') setTokenError(t('tokenInactive').replace('{n}', n));
      else if (data.code === 'TOKEN_IN_USE') {
        const held = data.ticket && services.find(s => String(s.serviceCode) === String(data.ticket.serviceID));
        setTokenError(held
          ? t('tokenInUseService').replace('{n}', n).replace('{service}', getTitle(held))
          : t('tokenInUse').replace('{n}', n));
      } else if (data.code === 'TOKEN_MODE_OFF' || data.code === 'TOKEN_REQUIRED') {
        // Switched back to ticket mode meanwhile: the confirm screen replaces the keypad
        refreshMode();
        setTokenValue('');
        setError('tokenModeChanged');
      } else {
        setTokenError(t('errorCreateTicket'));
      }
    } finally {
      setCreating(false);
    }
  };

  const changeTokenValue = (v) => {
    setTokenValue(v);
    setTokenError('');
  };

  // Return to the home screen after a period without touches (ticket view has its own timer)
  const idleTimer = useRef(null);
  const atHome = !path.length && !selectedLeaf && !ticket;
  useEffect(() => {
    const blocked = atHome || ticket || showSettings || showAdminLogin || showAppearance;
    const reset = () => {
      clearTimeout(idleTimer.current);
      if (!blocked) idleTimer.current = setTimeout(goHome, IDLE_RESET_MS);
    };
    reset();
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    return () => {
      clearTimeout(idleTimer.current);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [atHome, ticket, showSettings, showAdminLogin, showAppearance, goHome]);

  // ---------- Settings & appearance (admin only) ----------

  const handleSaveSettings = (key, value) => savePreference(key, value, adminSession?.token);

  const openPanel = (panel) => {
    if (panel === 'appearance') setShowAppearance(true);
    else setShowSettings(true);
  };

  const requireAdmin = (panel) => {
    if (adminSession && adminSession.expiresAt > Date.now()) {
      openPanel(panel);
    } else {
      setAdminSession(null);
      setAfterLogin(panel);
      setShowAdminLogin(true);
    }
  };

  const closeSettings = () => {
    setShowSettings(false);
    setAdminSession(null); // lock again so the kiosk is never left unlocked
  };

  // From Settings straight into the appearance editor, keeping the admin session
  const switchToAppearance = () => {
    setShowSettings(false);
    setShowAppearance(true);
  };

  const closeAppearance = () => {
    setShowAppearance(false);
    setPreviewTheme(null); // back to the saved theme
    setAdminSession(null);
  };

  const saveActiveTheme = async (draft) => {
    const result = await savePreference('theme', JSON.stringify(draft), adminSession?.token);
    if (result.ok) await reloadPreferences();
    return result;
  };

  const saveThemeLibrary = (list) => savePreference('themes', JSON.stringify(list), adminSession?.token);

  const changeLanguage = (code) => {
    setLanguage(code);
    localStorage.setItem('ticketLanguage', code);
  };

  // ---------- Render ----------

  const viewKey = ticket ? `ticket-${ticket.id}` : selectedLeaf ? `confirm-${selectedLeaf.serviceCode}` : `menu-${currentParent ?? 'root'}`;
  const sectionTitle = path.length ? getTitle(path[path.length - 1]) : '';

  return (
    <div className="ts-app">
      {showSplash && <SplashScreen onFinish={() => setShowSplash(false)} prefs={prefs} />}

      <Header
        language={language}
        onLanguageChange={changeLanguage}
        prefs={prefs}
        loading={prefsLoading || loadingServices}
        onRefreshMenu={loadServices}
        lastUpdated={lastUpdated}
        onOpenSettings={() => requireAdmin('settings')}
        onOpenAppearance={() => requireAdmin('appearance')}
        onOpenAbout={() => setShowAbout(true)}
      />

      <main className="ts-main">
        <div key={viewKey} className={`ts-view ts-enter-${direction} ${!ticket && !selectedLeaf ? 'ts-view-menu' : ''}`}>
          {!ticket && !selectedLeaf && (
            <>
              {path.length === 0 ? (
                theme.content.showWelcome && (
                  <section className="ts-hero">
                    <h1 className="ts-hero-title">{theme.content.welcomeTitle[language] || t('welcome')}</h1>
                    <p className="ts-hero-sub">{theme.content.welcomeSubtitle[language] || t('welcomeSub')}</p>
                  </section>
                )
              ) : (
                <section className="ts-section-bar">
                  <button className="ts-back" onClick={onBack}>
                    <Icon name="arrowLeft" size={28} strokeWidth={2.2} />
                    <span>{t('back')}</span>
                  </button>
                  <div className="ts-section-text">
                    <div className="ts-section-kicker">{t('chooseIn')}</div>
                    <h1 className="ts-section-title">{sectionTitle}</h1>
                  </div>
                </section>
              )}

              {error && (
                <div className="ts-alert" role="alert">
                  <Icon name="alert" size={26} strokeWidth={2} />
                  <span>{t(error)}</span>
                  {error === 'errorLoadServices' && (
                    <button className="ts-alert-action" onClick={loadServices}>↻</button>
                  )}
                </div>
              )}

              {!services.length && loadingServices ? (
                <div className="ts-empty"><span className="ts-spinner ts-spinner-dark" /> {t('loading')}</div>
              ) : (
                <ServiceMenu
                  services={currentList}
                  getTitle={getTitle}
                  getDesc={getDesc}
                  onSelect={onSelectService}
                  emptyText={t('noServices')}
                  t={t}
                />
              )}
            </>
          )}

          {!ticket && selectedLeaf && (
            <>
              <section className="ts-section-bar">
                <button className="ts-back" onClick={onBack} disabled={creating}>
                  <Icon name="arrowLeft" size={28} strokeWidth={2.2} />
                  <span>{t('back')}</span>
                </button>
              </section>
              {error && (
                <div className="ts-alert" role="alert">
                  <Icon name="alert" size={26} strokeWidth={2} />
                  <span>{t(error)}</span>
                </div>
              )}
              {smsStep ? (
                <PhoneEntry
                  service={selectedLeaf}
                  getTitle={getTitle}
                  value={phoneValue}
                  onChange={setPhoneValue}
                  onValidate={() => (queueMode === 'token' ? onValidateToken(phoneValue) : onValidate(phoneValue))}
                  onSkip={() => (queueMode === 'token' ? onValidateToken() : onValidate())}
                  onCancel={onBack}
                  language={language}
                  busy={creating}
                  validateLabel={queueMode === 'token' ? t('tokenValidate') : t('validate')}
                />
              ) : queueMode === 'token' ? (
                <TokenEntry
                  service={selectedLeaf}
                  getTitle={getTitle}
                  value={tokenValue}
                  onChange={changeTokenValue}
                  onValidate={() => onValidateToken()}
                  onSms={prefs?.smsEnabled ? () => setSmsStep(true) : undefined}
                  onCancel={onBack}
                  language={language}
                  busy={creating}
                  error={tokenError}
                />
              ) : (
                <FinalConfirm
                  service={selectedLeaf}
                  getTitle={getTitle}
                  getDesc={getDesc}
                  onValidate={() => onValidate()}
                  onSms={prefs?.smsEnabled ? () => setSmsStep(true) : undefined}
                  onCancel={onBack}
                  language={language}
                  busy={creating}
                />
              )}
            </>
          )}

          {ticket && (
            <PrintView
              tokenMode={ticket.tokenID != null}
              ticket={ticket}
              service={selectedLeaf}
              getTitle={getTitle}
              onFinish={goHome}
              language={language}
              prefs={prefs}
            />
          )}
        </div>
      </main>

      {showAdminLogin && (
        <AdminLogin
          onSuccess={(token, expiresAt) => {
            setAdminSession({ token, expiresAt });
            setShowAdminLogin(false);
            openPanel(afterLogin);
          }}
          onClose={() => setShowAdminLogin(false)}
        />
      )}

      {showSettings && prefs && adminSession && (
        <Settings
          prefs={prefs}
          onSave={handleSaveSettings}
          onSaved={reloadPreferences}
          onClose={closeSettings}
          onOpenAppearance={switchToAppearance}
        />
      )}

      {showAppearance && prefs && adminSession && (
        <ThemeEditor
          savedTheme={prefs.theme}
          library={prefs.themeLibrary}
          onPreview={setPreviewTheme}
          onSaveActive={saveActiveTheme}
          onSaveLibrary={saveThemeLibrary}
          onClose={closeAppearance}
        />
      )}

      {showAbout && prefs && (
        <About prefs={prefs} onClose={() => setShowAbout(false)} />
      )}
    </div>
  );
}

export default App;
