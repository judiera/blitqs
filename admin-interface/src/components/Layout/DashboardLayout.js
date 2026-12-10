import React, { useState, useEffect, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import usePreferences from '../../usePreferences';
import api, { decodeToken, getToken, docsUrl } from '../../api';
import Icon from '../Icon';
import appBuild, { shortLabel } from '../../appBuild';
import { useDemoMode } from '../../pages/Launcher/DemoPanel';
import { pro, useModules } from '../../modules';
import './DashboardLayout.css';

const NAV_GROUPS = [
  {
    label: 'Overview',
    items: [
      { path: '/', icon: 'home', label: 'Dashboard', roles: ['admin', 'agent'] },
      { path: '/tickets', icon: 'ticket', label: 'Tickets', roles: ['admin', 'agent'] },
      { path: '/counter-forecast', icon: 'target', label: 'Counter Forecast', roles: ['admin', 'agent'] },
    ],
  },
  {
    label: 'Operations',
    items: [
      { path: '/agent/caller', icon: 'phone', label: 'Agent Caller', roles: ['admin', 'agent'] },
      { path: '/messages', icon: 'chat', label: 'Messages', roles: ['admin', 'agent'] },
    ],
  },
  {
    label: 'Administration',
    items: [
      { path: '/setup', icon: 'wand', label: 'Setup Wizard', roles: ['admin'] },
      { path: '/services', icon: 'layers', label: 'Services', roles: ['admin'] },
      { path: '/service-templates', icon: 'apps', label: 'Service Templates', roles: ['admin'] },
      { path: '/slas', icon: 'shield', label: 'SLA', roles: ['admin'] },
      { path: '/tokens', icon: 'token', label: 'Numbering & tokens', roles: ['admin'] },
      { path: '/wrap-up-codes', icon: 'chat', label: 'Wrap-up Codes', roles: ['admin'] },
      { path: '/agents', icon: 'users', label: 'Agents', roles: ['admin'] },
      { path: '/counters', icon: 'desk', label: 'Counters', roles: ['admin'] },
      { path: '/media', icon: 'image', label: 'Media', roles: ['admin'] },
      { path: '/breaking-news', icon: 'news', label: 'Breaking News', roles: ['admin'] },
      { path: '/emergency-info', icon: 'alert', label: 'Emergency Alerts', roles: ['admin'] },
      { path: '/data-tools', icon: 'database', label: 'Data Tools', roles: ['admin'] },
      { path: '/system', icon: 'monitor', label: 'System Status', roles: ['admin'] },
      { path: '/test-center', icon: 'flask', label: 'Test Center', roles: ['admin'] },
      { path: '/preferences', icon: 'settings', label: 'Preferences', roles: ['admin'] },
    ],
  },
  {
    label: 'About',
    // Static pages served by the API; they open in a new tab
    items: [
      { path: '/about', icon: 'info', label: 'About BlitQS', roles: ['admin', 'agent'] },
      { href: docsUrl('manuel-utilisateur.html'), icon: 'book', label: 'User manual', roles: ['admin', 'agent'] },
      { href: docsUrl('livre-blanc.html'), icon: 'document', label: 'White paper', roles: ['admin', 'agent'] },
    ],
  },
];

/** Core groups plus the BlitQS Pro entries (src/pro) whose module is active. */
function navGroups(has) {
  const extra = (pro?.nav || []).filter(item => !item.module || has(item.module));
  return NAV_GROUPS.map(group => {
    const items = [...group.items];
    extra.filter(item => item.group === group.label).forEach(item => {
      const at = items.findIndex(i => i.path === item.after);
      items.splice(at >= 0 ? at + 1 : items.length, 0, item);
    });
    return { ...group, items };
  });
}

const NAV_STORAGE_KEY = 'adminNavCollapsed';
const HEALTH_INTERVAL_MS = 30000;

const isActivePath = (itemPath, pathname) =>
  itemPath === '/' ? pathname === '/' : pathname === itemPath || pathname.startsWith(`${itemPath}/`);

const readCollapsed = () => {
  try {
    return localStorage.getItem(NAV_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
};

const DashboardLayout = ({ children, onLogout, userRole: userRoleProp, theme, toggleTheme }) => {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [online, setOnline] = useState(null); // null = checking, true/false = last result
  const [now, setNow] = useState(new Date());
  const location = useLocation();
  const demo = useDemoMode();
  const navigate = useNavigate();
  const { prefs } = usePreferences();

  const token = getToken();
  const claims = token ? decodeToken(token) : null;
  const userRole = userRoleProp || claims?.role || 'agent';
  const userName = claims?.agentName || localStorage.getItem('agentName') || 'User';
  const initials = userName.slice(0, 2).toUpperCase();

  const toggleNav = useCallback(() => {
    setCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem(NAV_STORAGE_KEY, String(next));
      } catch {
        /* storage unavailable: keep in memory only */
      }
      return next;
    });
  }, []);

  // Ctrl+B toggles the navigation pane, like many desktop apps
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleNav();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleNav]);

  // Server connection indicator for the status bar
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        await api.get('/display/health', { timeout: 5000 });
        if (!cancelled) setOnline(true);
      } catch {
        if (!cancelled) setOnline(false);
      }
    };
    check();
    const id = setInterval(check, HEALTH_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const modules = useModules();

  // Status bar clock (minute precision is enough)
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(id);
  }, []);

  const groups = navGroups(modules.has)
    .map(group => ({ ...group, items: group.items.filter(item => item.roles.includes(userRole)) }))
    .filter(group => group.items.length > 0);

  const currentItem = groups
    .flatMap(group => group.items)
    .find(item => item.path && isActivePath(item.path, location.pathname));

  const appName = prefs?.appName || appBuild.name;

  const handleLogout = () => {
    if (onLogout) onLogout();
    navigate('/welcome?stay');
  };

  return (
    <div className={`app-window ${collapsed ? 'nav-collapsed' : ''}`}>
      <header className="titlebar">
        <button
          className="titlebar-btn"
          onClick={toggleNav}
          title={collapsed ? 'Expand navigation (Ctrl+B)' : 'Collapse navigation (Ctrl+B)'}
          aria-label="Toggle navigation"
          aria-expanded={!collapsed}
        >
          <Icon name="menu" />
        </button>
        <div className="titlebar-brand">
          {prefs?.logo && <img src={prefs.logo} alt="" className="titlebar-logo" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
          <span className="titlebar-app">{appName}</span>
          {currentItem && (
            <>
              <span className="titlebar-sep" aria-hidden="true">›</span>
              <span className="titlebar-page">{currentItem.label}</span>
            </>
          )}
        </div>
        {demo && (
          <Link to="/welcome?stay" className="titlebar-demo" title="Demo mode: demo database with live activity. Leave it from the start page.">
            DEMO
          </Link>
        )}
        <div className="titlebar-spacer" />
        <div className="titlebar-actions">
          <button
            className="titlebar-btn"
            onClick={() => navigate('/welcome?stay')}
            title="Start page: switch to Agent, Kiosk or Calling screen"
            aria-label="Start page"
          >
            <Icon name="apps" />
          </button>
          <button
            className="titlebar-btn"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label="Toggle theme"
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
          <div className="titlebar-user" title={`${userName} (${userRole})`}>
            <span className="titlebar-avatar" aria-hidden="true">{initials}</span>
            <span className="titlebar-username">{userName}</span>
          </div>
          <button className="titlebar-btn" onClick={handleLogout} title="Sign out" aria-label="Sign out">
            <Icon name="logout" />
          </button>
        </div>
      </header>

      <div className="window-body">
        <nav className="navpane" aria-label="Main navigation">
          {groups.map(group => (
            <div className="nav-group" key={group.label}>
              {collapsed ? (
                <div className="nav-group-divider" role="separator" />
              ) : (
                <div className="nav-group-label">{group.label}</div>
              )}
              {group.items.map(item => {
                if (item.href) {
                  return (
                    <a
                      key={item.href}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nav-item"
                      title={collapsed ? item.label : `${item.label} (opens in a new tab)`}
                    >
                      <Icon name={item.icon} size={18} className="nav-icon" />
                      {!collapsed && <span className="nav-label">{item.label}</span>}
                    </a>
                  );
                }
                const active = isActivePath(item.path, location.pathname);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`nav-item ${active ? 'active' : ''}`}
                    title={collapsed ? item.label : undefined}
                    aria-current={active ? 'page' : undefined}
                  >
                    <Icon name={item.icon} size={18} className="nav-icon" />
                    {!collapsed && <span className="nav-label">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <main className="content-pane">
          <div className="content-scroll">{children}</div>
        </main>
      </div>

      <footer className="statusbar">
        <span className={`status-item status-conn ${online === false ? 'offline' : online ? 'online' : ''}`}>
          <span className="status-dot" aria-hidden="true" />
          {online === null ? 'Connecting…' : online ? 'Connected to server' : 'Server unreachable'}
        </span>
        {prefs?.company && <span className="status-item">{prefs.company}</span>}
        <span className="statusbar-spacer" />
        <span className="status-item">
          <Icon name="user" size={12} /> {userName} · {userRole === 'admin' ? 'Administrator' : 'Agent'}
        </span>
        <Link to="/about" className="status-item status-version" title={`${appBuild.label}${appBuild.commit ? ` (${appBuild.commit})` : ''}: about, changelog`}>
          {appBuild.name} {shortLabel}
        </Link>
        <span className="status-item">
          {now.toLocaleDateString(undefined, { day: '2-digit', month: 'short' })}{' '}
          {now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
        </span>
      </footer>
    </div>
  );
};

export default DashboardLayout;
