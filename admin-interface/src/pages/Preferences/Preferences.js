import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api, { assetUrl } from '../../api';
import { useToast } from '../../components/ToastNotification';
import LogoUpload from '../../components/LogoUpload';
import './Preferences.css';

/*
 * Site preferences: only the keys that an app actually reads.
 * (Audit 2026-12-04: 89 unused keys were removed from the database; a backup is in
 * ticketing-system/backups/sitepreferences-removed-2026-12-04.json.)
 *
 * Not edited here on purpose:
 *  - kiosk look (touchscreen_theme / touchscreen_themes): kiosk → ⋮ → Appearance
 *  - calling-screen layout, colours and voice: per screen, in the calling screen's editor
 *
 * `def` must match the fallback used by the app that reads the key.
 */
const SECTIONS = [
  {
    id: 'general',
    title: 'Organisation',
    desc: 'Shared by the kiosk, the tickets, the calling screen and this admin.',
    fields: [
      { key: 'company', label: 'Company name', type: 'text', def: '',
        help: 'Kiosk header, printed ticket, calling screen [company_name], admin status bar.' },
      { key: 'location', label: 'Branch / location', type: 'text', def: '',
        help: 'Kiosk header, printed ticket, calling screen [company_location], start page.' },
      { key: 'logo', label: 'Company logo (admin)', type: 'url', def: '/logo.svg', copyTo: 'touchscreen_logo',
        help: 'Title bar and start page of this admin. Upload a PNG, JPEG or SVG (2 MB max), or enter a web path (/logo.svg) or an http(s) URL.' },
    ],
  },
  {
    id: 'screen',
    title: 'Calling screen',
    desc: 'Layout, colours and voice are set on each screen, in its own editor.',
    fields: [
      { key: 'screen_display_timeout', label: 'Call highlight duration', type: 'number', unit: 's', min: 5, max: 600, def: '20',
        help: 'After this delay a called ticket is automatically marked as shown.' },
    ],
  },
  {
    id: 'kiosk',
    title: 'Kiosk',
    desc: 'Colours and theme are edited on the kiosk itself: ⋮ → Appearance.',
    fields: [
      { key: 'touchscreen_logo', label: 'Kiosk logo', type: 'url', def: '/logo.svg',
        help: 'Header and splash screen of the kiosk. Upload a PNG, JPEG or SVG (2 MB max), or enter a path or URL.' },
      { key: 'touchscreen_appName', label: 'Application name', type: 'text', def: 'BLIT QS Touchscreen',
        help: 'Shown in the kiosk “About” panel.' },
    ],
  },
  {
    id: 'printing',
    title: 'Ticket printing',
    desc: 'Ticket printed by the kiosk (print service, port 3101). Not used in token mode (Tokens page).',
    fields: [
      { key: 'touchscreen_ticketAutoPrint', label: 'Print automatically', type: 'bool', def: 'true',
        help: 'Off: the customer only sees the number on screen.' },
      { key: 'touchscreen_ticketPrinterName', label: 'Printer name', type: 'text', def: '', placeholder: 'Windows default printer',
        help: 'Exact Windows printer name. Empty = default printer.' },
      { key: 'touchscreen_ticketPaperWidth', label: 'Paper width', type: 'number', unit: 'mm', min: 40, max: 120, def: '88' },
      { key: 'touchscreen_ticketAutoCloseDelay', label: 'Ticket screen delay', type: 'number', unit: 's', min: 1, max: 60, def: '5',
        help: 'How long the kiosk shows the ticket after printing.' },
    ],
  },
  {
    id: 'content',
    title: 'Ticket content',
    desc: 'What is printed on the ticket, and the size of each line.',
    rows: [
      { label: 'Company', show: 'touchscreen_ticketShowCompany', size: 'touchscreen_ticketCompanyFontSize', sizeDef: '14' },
      { label: 'Branch', show: 'touchscreen_ticketShowSite', size: 'touchscreen_ticketSiteFontSize', sizeDef: '12' },
      { label: 'Date and time', show: 'touchscreen_ticketShowDateTime', size: 'touchscreen_ticketDateTimeFontSize', sizeDef: '11' },
      { label: 'Title (“Your ticket”)', show: 'touchscreen_ticketShowTitle', size: 'touchscreen_ticketTitleFontSize', sizeDef: '18' },
      { label: 'Ticket number', show: 'touchscreen_ticketShowNumber', size: 'touchscreen_ticketNumberFontSize', sizeDef: '48' },
      { label: 'Service', show: 'touchscreen_ticketShowService', size: 'touchscreen_ticketServiceFontSize', sizeDef: '20' },
      { label: 'Thank-you message', show: 'touchscreen_ticketShowThanks', size: 'touchscreen_ticketThanksFontSize', sizeDef: '12' },
    ],
    fields: [
      { key: 'touchscreen_ticketThanksText', label: 'Thank-you message', type: 'text', def: 'Thank you for waiting' },
      { key: 'touchscreen_ticketLineSpacing', label: 'Line spacing', type: 'number', step: 0.1, min: 0.8, max: 3, def: '1.4' },
    ],
  },
];

/** Every editable key with its default value. */
const DEFAULTS = (() => {
  const d = {};
  SECTIONS.forEach(s => {
    (s.fields || []).forEach(f => { d[f.key] = f.def; });
    (s.rows || []).forEach(r => { d[r.show] = 'true'; d[r.size] = r.sizeDef; });
  });
  return d;
})();

const isWindowsPath = (v) => /^[a-z]:\\|^\\\\/i.test((v || '').trim());

const Preferences = () => {
  const toast = useToast();
  // The toast context value is recreated on every render: keep it out of effect deps.
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [saved, setSaved] = useState(null);   // values as stored (with defaults filled in)
  const [values, setValues] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/sitepreferences');
      const data = res.data || {};
      const v = {};
      Object.keys(DEFAULTS).forEach(k => {
        v[k] = data[k] !== undefined && data[k] !== null ? String(data[k]) : DEFAULTS[k];
      });
      setSaved(v);
      setValues(v);
    } catch (err) {
      toastRef.current.error('Could not load preferences');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const changed = useMemo(
    () => (saved ? Object.keys(DEFAULTS).filter(k => values[k] !== saved[k]) : []),
    [saved, values]
  );

  const set = (key, value) => setValues(prev => ({ ...prev, [key]: value }));

  const save = async () => {
    setSaving(true);
    const failed = [];
    for (const key of changed) {
      try {
        await api.put(`/sitepreferences/${encodeURIComponent(key)}`, { value: values[key] });
      } catch {
        failed.push(key);
      }
    }
    setSaving(false);
    if (failed.length) {
      toast.error(`Could not save: ${failed.join(', ')}`);
    } else {
      toast.success(changed.length === 1 ? 'Preference saved' : `${changed.length} preferences saved`);
    }
    // Keep what failed as unsaved; everything else is now the stored value.
    setSaved(prev => {
      const next = { ...prev };
      changed.forEach(k => { if (!failed.includes(k)) next[k] = values[k]; });
      return next;
    });
  };

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (!changed.length) return undefined;
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [changed.length]);

  const renderInput = (f) => {
    const value = values[f.key] ?? '';
    const id = `pref-${f.key}`;
    if (f.type === 'bool') {
      return (
        <label className="pref-switch">
          <input
            id={id}
            type="checkbox"
            checked={value !== 'false'}
            onChange={(e) => set(f.key, e.target.checked ? 'true' : 'false')}
          />
          <span>{value !== 'false' ? 'On' : 'Off'}</span>
        </label>
      );
    }
    if (f.type === 'number') {
      return (
        <div className="pref-number">
          <input
            id={id}
            type="number"
            value={value}
            min={f.min}
            max={f.max}
            step={f.step || 1}
            onChange={(e) => set(f.key, e.target.value)}
          />
          {f.unit && <span className="pref-unit">{f.unit}</span>}
        </div>
      );
    }
    return (
      <input
        id={id}
        type="text"
        value={value}
        placeholder={f.placeholder}
        onChange={(e) => set(f.key, e.target.value)}
      />
    );
  };

  const renderField = (f) => (
    <div className={`pref-row ${changed.includes(f.key) ? 'is-changed' : ''}`} key={f.key}>
      <div className="pref-label">
        <label htmlFor={`pref-${f.key}`}>{f.label}</label>
        {f.help && <span className="pref-help">{f.help}</span>}
        {f.type === 'url' && isWindowsPath(values[f.key]) && (
          <span className="pref-warn">A Windows file path can’t be shown by a browser. Use /logo.svg or an http(s) URL.</span>
        )}
      </div>
      <div className="pref-control">
        {renderInput(f)}
        {f.type === 'url' && values[f.key] && !isWindowsPath(values[f.key]) && (
          <img className="pref-logo-preview" src={assetUrl(values[f.key])} alt="" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} onLoad={(e) => { e.currentTarget.style.visibility = 'visible'; }} />
        )}
        {f.type === 'url' && (
          <LogoUpload onUploaded={(url) => { set(f.key, url); toast.success('Logo uploaded. Click Save changes to use it.'); }} />
        )}
        {f.copyTo && values[f.key] && !isWindowsPath(values[f.key]) && values[f.key] !== values[f.copyTo] && (
          <button type="button" className="btn btn-ghost" title="Use this logo on the kiosk too" onClick={() => set(f.copyTo, values[f.key])}>
            Use on kiosk too
          </button>
        )}
      </div>
    </div>
  );

  const renderContentRows = (rows) => (
    <div className="pref-content-table" role="table" aria-label="Ticket lines">
      <div className="pref-content-head" role="row">
        <span role="columnheader">Line</span>
        <span role="columnheader">Printed</span>
        <span role="columnheader">Font size</span>
      </div>
      {rows.map(r => {
        const on = values[r.show] !== 'false';
        const dirty = changed.includes(r.show) || changed.includes(r.size);
        return (
          <div className={`pref-content-row ${dirty ? 'is-changed' : ''}`} role="row" key={r.show}>
            <span role="cell">{r.label}</span>
            <span role="cell">
              <input
                type="checkbox"
                aria-label={`Print ${r.label}`}
                checked={on}
                onChange={(e) => set(r.show, e.target.checked ? 'true' : 'false')}
              />
            </span>
            <span role="cell" className="pref-number">
              <input
                type="number"
                aria-label={`${r.label} font size`}
                min={6}
                max={120}
                value={values[r.size] ?? ''}
                disabled={!on}
                onChange={(e) => set(r.size, e.target.value)}
              />
              <span className="pref-unit">px</span>
            </span>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="page preferences-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Preferences</h1>
          <p className="page-subtitle">Site-wide settings used by the kiosk, the tickets and the calling screen.</p>
        </div>
        <div className="page-actions">
          {changed.length > 0 && <span className="pref-dirty">{changed.length} unsaved</span>}
          <button className="btn btn-secondary" onClick={() => setValues(saved)} disabled={!changed.length || saving}>
            Discard
          </button>
          <button className="btn btn-primary" onClick={save} disabled={!changed.length || saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>

      {loading && !saved ? (
        <div className="loading-container"><div className="spinner" /></div>
      ) : (
        <div className="pref-sections">
          {SECTIONS.map(s => (
            <section className="card pref-section" key={s.id} aria-labelledby={`sec-${s.id}`}>
              <header className="pref-section-head">
                <h2 id={`sec-${s.id}`}>{s.title}</h2>
                {s.desc && <p>{s.desc}</p>}
              </header>
              {s.rows && renderContentRows(s.rows)}
              {(s.fields || []).map(renderField)}
            </section>
          ))}
        </div>
      )}
    </div>
  );
};

export default Preferences;
