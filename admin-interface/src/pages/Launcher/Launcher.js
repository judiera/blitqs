import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../../components/Icon';
import usePreferences from '../../usePreferences';
import DemoPanel, { useDemoMode } from './DemoPanel';
import appBuild from '../../appBuild';
import './Launcher.css';
import { pro } from '../../modules';

/**
 * Start page: choose which part of BlitQS this screen shows.
 * Admin and Agent live in this app; the kiosk (3003) and the calling
 * screen (3004) are separate apps, opened on the same host by default.
 * A device can remember its choice and open it automatically at start-up
 * (with a short countdown that can be cancelled).
 */

const proto = typeof window !== 'undefined' ? window.location.protocol : 'http:';
const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
export const KIOSK_URL = process.env.REACT_APP_KIOSK_URL || `${proto}//${host}:3003`;
export const SCREEN_URL = process.env.REACT_APP_SCREEN_URL || `${proto}//${host}:3004`;
// Built by blitqs_android/build.ps1 and blitqs_windows/build.ps1 into the screen app's public folder
const ANDROID_APP_URL = `${SCREEN_URL}/blitqs-android.apk`;
const WINDOWS_APP_URL = `${SCREEN_URL}/blitqs-windows.exe`;

const DEFAULT_KEY = 'launcherDefault';
const AUTO_DELAY = 5;

const APPS = [
  {
    key: 'admin',
    label: 'Administration',
    desc: 'Dashboard, services, agents, counters, preferences and system.',
    icon: 'shield',
    route: '/',
    needsLogin: true,
  },
  {
    key: 'agent',
    label: 'Agent',
    desc: 'Counter desk: call, serve, transfer and close tickets.',
    icon: 'headset',
    route: '/agent/caller',
    needsLogin: true,
  },
  {
    key: 'kiosk',
    label: 'Kiosk',
    desc: 'Touchscreen where customers pick a service and take a ticket.',
    icon: 'kiosk',
    url: KIOSK_URL,
  },
  {
    key: 'screen',
    label: 'Calling screen',
    desc: 'Display showing the tickets called and their counter.',
    icon: 'monitor',
    url: SCREEN_URL,
  },
];

/** Reachability probe for a separate app: an opaque no-cors answer means something listens. */
async function probe(url, timeoutMs = 3000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal });
    return 'ok';
  } catch {
    return 'fail';
  } finally {
    clearTimeout(timer);
  }
}

const STATUS_TEXT = { checking: 'Checking…', ok: 'Running', fail: 'Not reachable' };

const Launcher = ({ isAuthenticated }) => {
  const navigate = useNavigate();
  const { prefs } = usePreferences();
  const demo = useDemoMode();
  const [remember, setRemember] = useState(false);
  const [savedDefault, setSavedDefault] = useState(() => localStorage.getItem(DEFAULT_KEY) || '');
  const [countdown, setCountdown] = useState(null);
  const [status, setStatus] = useState({ kiosk: 'checking', screen: 'checking' });
  const timerRef = useRef(null);

  const checkApps = useCallback(() => {
    setStatus({ kiosk: 'checking', screen: 'checking' });
    APPS.filter(a => a.url).forEach(async (a) => {
      const s = await probe(a.url);
      setStatus(prev => ({ ...prev, [a.key]: s }));
    });
  }, []);

  useEffect(() => { checkApps(); }, [checkApps]);

  const open = useCallback((app) => {
    if (app.url) {
      window.location.assign(app.url);
    } else if (app.needsLogin && !isAuthenticated) {
      navigate(`/login?next=${encodeURIComponent(app.route)}`);
    } else {
      navigate(app.route);
    }
  }, [isAuthenticated, navigate]);

  const choose = (app) => {
    stopCountdown();
    if (remember) {
      localStorage.setItem(DEFAULT_KEY, app.key);
      setSavedDefault(app.key);
    }
    open(app);
  };

  const stopCountdown = () => {
    clearInterval(timerRef.current);
    timerRef.current = null;
    setCountdown(null);
  };

  const forget = () => {
    stopCountdown();
    localStorage.removeItem(DEFAULT_KEY);
    setSavedDefault('');
  };

  // Auto-open the remembered app once, unless the user arrived here on purpose (?stay).
  useEffect(() => {
    const app = APPS.find(a => a.key === savedDefault);
    const stay = new URLSearchParams(window.location.search).has('stay');
    if (!app || stay) return undefined;
    let left = AUTO_DELAY;
    setCountdown(left);
    timerRef.current = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(timerRef.current);
        timerRef.current = null;
        setCountdown(null);
        open(app);
      } else {
        setCountdown(left);
      }
    }, 1000);
    return () => clearInterval(timerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const defaultApp = APPS.find(a => a.key === savedDefault);
  const appName = prefs?.appName || appBuild.name;

  return (
    <div className="launcher">
      <div className="launcher-inner">
        <header className="launcher-header">
          {prefs?.logo && (
            <img
              src={prefs.logo}
              alt=""
              className="launcher-logo"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          )}
          <div>
            <h1>{appName}</h1>
            <p>
              {[prefs?.company, prefs?.location].filter(Boolean).join(' · ') || 'Queue Management System'}
            </p>
          </div>
        </header>

        {demo && <DemoPanel demo={demo} />}

        <h2 className="launcher-title">What should this screen show?</h2>

        {countdown !== null && defaultApp && (
          <div className="launcher-banner" role="status">
            <span>
              Opening <strong>{defaultApp.label}</strong> in {countdown} s…
            </span>
            <div className="launcher-banner-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={stopCountdown}>Stay here</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => { stopCountdown(); open(defaultApp); }}>Open now</button>
            </div>
          </div>
        )}

        <div className="launcher-grid">
          {APPS.map(app => {
            const st = app.url ? status[app.key] : null;
            return (
              <button
                key={app.key}
                type="button"
                className={`launcher-tile tile-${app.key} ${savedDefault === app.key ? 'is-default' : ''}`}
                onClick={() => choose(app)}
              >
                <span className="launcher-tile-icon"><Icon name={app.icon} size={36} strokeWidth={1.4} /></span>
                <span className="launcher-tile-body">
                  <span className="launcher-tile-label">
                    {app.label}
                    {savedDefault === app.key && <span className="launcher-chip">Default</span>}
                  </span>
                  <span className="launcher-tile-desc">{app.desc}</span>
                  <span className="launcher-tile-meta">
                    {st ? (
                      <span className={`launcher-status status-${st}`}>
                        <span className="launcher-dot" aria-hidden="true" />
                        {STATUS_TEXT[st]}
                      </span>
                    ) : (
                      <span className="launcher-status">
                        {isAuthenticated ? 'Signed in' : 'Sign-in required'}
                      </span>
                    )}
                  </span>
                </span>
                <Icon name="arrowRight" size={18} className="launcher-tile-arrow" />
              </button>
            );
          })}
        </div>

        {/* The Windows and Android apps come with BlitQS Pro */}
        {pro && (
        <div className="launcher-android">
          <Icon name="download" size={18} />
          <span>
            Kiosk or calling screen on its own device? Full screen, sound without a click:{' '}
            <a href={WINDOWS_APP_URL} download>BlitQS for Windows PC</a>
            {' '}(a single file to run) ·{' '}
            <a href={ANDROID_APP_URL} download>BlitQS for Android tablet or TV box</a>
            {' '}(open the file on the device to install it).
          </span>
        </div>
        )}

        {demo === false && <DemoPanel demo={demo} />}

        <footer className="launcher-footer">
          <label className="launcher-remember">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Open my choice automatically on this device
          </label>
          <div className="launcher-footer-right">
            {defaultApp && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={forget}>
                Forget default ({defaultApp.label})
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={checkApps}>
              <Icon name="refresh" /> Recheck
            </button>
          </div>
        </footer>
        <div className="launcher-version">{appBuild.label}{appBuild.commit ? ` (${appBuild.commit})` : ''}</div>
      </div>
    </div>
  );
};

export default Launcher;
