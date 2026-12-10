import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api from './api';

/*
 * Editions and optional modules (server: helpers/modules.js, GET /modules).
 *
 * The Community edition has no `src/pro/` folder. BlitQS Pro adds it: its index.js exports
 *   routes   [{ path, module?, roles, element }]          extra pages
 *   nav      [{ group, after?, path, icon, label, roles, module? }]   sidebar entries
 *   dashboardPanels  [{ module, Component }]               panels at the top of the Dashboard
 *   dataToolsTabs    [{ id, label, module, Component, first? }]       Data Tools tabs
 *   useAgentCaller(props) -> { toolbar, banners, onLogout }  Agent Caller additions
 * A Pro part shows only while the server says its module is active (licence).
 */

// require.context finds src/pro/index.js when present (and nothing, without error, when absent).
// REACT_APP_EDITION=community leaves it out of the build even when the folder is there
// (packaging/package.ps1 builds both editions from one source folder).
const proContext = process.env.REACT_APP_EDITION === 'community' ? null : require.context('./', true, /^\.\/pro\/index\.js$/);
export const pro = proContext && proContext.keys().length ? proContext(proContext.keys()[0]).default : null;

const noAgentCaller = () => ({ toolbar: null, banners: null, onLogout: null });
export const useAgentCallerExtension = (pro && pro.useAgentCaller) || noAgentCaller;

const EMPTY = { edition: 'community', modules: [], licence: null, loaded: false };
const ModulesContext = createContext({ ...EMPTY, has: () => false, refresh: () => {} });

export function ModulesProvider({ children }) {
  const [info, setInfo] = useState(EMPTY);

  const refresh = useCallback(async () => {
    try {
      const r = await api.get('/modules');
      setInfo({ edition: 'community', modules: [], licence: null, ...r.data, loaded: true });
    } catch {
      setInfo(prev => ({ ...prev, loaded: true })); // older server: Community behaviour
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 10 * 60 * 1000); // licence expiry, licence uploaded elsewhere
    return () => clearInterval(t);
  }, [refresh]);

  const value = useMemo(() => ({
    ...info,
    has: (id) => !!pro && info.modules.includes(id),
    refresh,
  }), [info, refresh]);

  return <ModulesContext.Provider value={value}>{children}</ModulesContext.Provider>;
}

export const useModules = () => useContext(ModulesContext);

/** Page shown when a Pro page is opened without its module (no licence, or Community). */
export function ProRequired({ name }) {
  const { licence, edition } = useModules();
  return (
    <div className="card" style={{ padding: 'var(--spacing-lg)', maxWidth: 640 }}>
      <h2 style={{ marginTop: 0 }}>{name || 'This page'} is part of BlitQS Pro</h2>
      <p>
        {edition === 'pro' && licence?.message
          ? `${licence.message}. An administrator can install the licence in About › BlitQS Pro licence.`
          : 'This server runs the BlitQS Community edition.'}
      </p>
    </div>
  );
}

/** Wraps a Pro page: shows it only while its module is active. */
export function ModuleGate({ module, name, children }) {
  const { has, loaded } = useModules();
  if (!module) return children;
  if (!loaded) return null;
  return has(module) ? children : <ProRequired name={name} />;
}

/** Badge for choices locked to BlitQS Pro (e.g. numbering on the Tokens page). */
export const ProBadge = () => (
  <span className="pro-badge" title="Part of BlitQS Pro">Pro</span>
);
