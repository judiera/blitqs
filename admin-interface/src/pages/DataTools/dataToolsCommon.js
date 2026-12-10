import React, { useEffect, useMemo, useRef, useState } from 'react';
import api from '../../api';

/** Error message of a failed call (also when the answer was expected as a file / Blob). */
export async function errorText(err, fallback) {
  const data = err?.response?.data;
  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text());
      return parsed.error || fallback;
    } catch {
      return fallback;
    }
  }
  return data?.error || data?.message || err?.message || fallback;
}

/** Calls the API and saves the file it answers with (name from Content-Disposition). */
export async function downloadFile(method, url, body, fallbackName = 'export') {
  const res = await api.request({ method, url, data: body, responseType: 'blob' });
  const disposition = res.headers['content-disposition'] || '';
  const name = /filename="?([^";]+)"?/i.exec(disposition)?.[1] || fallbackName;
  const href = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
  return name;
}

const pad = (n) => String(n).padStart(2, '0');
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

/** Quick periods: id -> { from, to } (local days). */
export const PERIODS = [
  { id: 'today', label: 'Today', range: (t) => [t, t] },
  { id: 'yesterday', label: 'Yesterday', range: (t) => [addDays(t, -1), addDays(t, -1)] },
  { id: '7d', label: 'Last 7 days', range: (t) => [addDays(t, -6), t] },
  { id: '30d', label: 'Last 30 days', range: (t) => [addDays(t, -29), t] },
  { id: 'month', label: 'This month', range: (t) => [new Date(t.getFullYear(), t.getMonth(), 1), t] },
  { id: 'lastMonth', label: 'Last month', range: (t) => [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0)] },
  { id: 'year', label: 'This year', range: (t) => [new Date(t.getFullYear(), 0, 1), t] },
];

export function periodRange(id) {
  const p = PERIODS.find(x => x.id === id);
  if (!p) return null;
  const [from, to] = p.range(new Date());
  return { from: isoDay(from), to: isoDay(to) };
}

/** Period picker: quick choices + two dates. value = { period, from, to }. */
export function PeriodPicker({ value, onChange }) {
  const pick = (id) => onChange({ period: id, ...periodRange(id) });
  return (
    <div className="dt-period">
      <div className="dt-chips">
        {PERIODS.map(p => (
          <button key={p.id} type="button" className={`dt-chip ${value.period === p.id ? 'is-active' : ''}`} onClick={() => pick(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="dt-dates">
        <label>
          <span>From</span>
          <input type="date" className="form-input" value={value.from} max={value.to}
            onChange={(e) => onChange({ ...value, period: 'custom', from: e.target.value })} />
        </label>
        <label>
          <span>To</span>
          <input type="date" className="form-input" value={value.to} min={value.from}
            onChange={(e) => onChange({ ...value, period: 'custom', to: e.target.value })} />
        </label>
      </div>
    </div>
  );
}

/**
 * Drop-down list of checkboxes. options: [{ value, label, indent? }]; value: selected values.
 * Nothing selected = "All".
 */
export function MultiPick({ label, options, value, onChange, allLabel = 'All', searchable = false }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const selected = new Set(value.map(String));
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter(o => String(o.label).toLowerCase().includes(s)) : options;
  }, [options, q]);
  const toggle = (v) => {
    const next = new Set(selected);
    if (next.has(String(v))) next.delete(String(v)); else next.add(String(v));
    onChange(options.filter(o => next.has(String(o.value))).map(o => o.value));
  };
  const summary = !value.length
    ? allLabel
    : value.length === 1
      ? (options.find(o => String(o.value) === String(value[0]))?.label ?? '1 selected')
      : `${value.length} selected`;
  return (
    <div className="dt-multi" ref={ref}>
      <span className="dt-field-label">{label}</span>
      <button type="button" className={`dt-multi-button ${value.length ? 'has-value' : ''}`} onClick={() => setOpen(o => !o)}>
        {summary}
      </button>
      {open && (
        <div className="dt-multi-menu">
          {searchable && (
            <input className="form-input dt-multi-search" placeholder="Search" value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
          )}
          <div className="dt-multi-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([])}>All</button>
          </div>
          <div className="dt-multi-list">
            {shown.map(o => (
              <label key={o.value} className="dt-check" style={o.indent ? { paddingLeft: 8 + o.indent * 16 } : undefined}>
                <input type="checkbox" checked={selected.has(String(o.value))} onChange={() => toggle(o.value)} />
                <span>{o.label}</span>
              </label>
            ))}
            {!shown.length && <div className="dt-muted dt-pad">Nothing found</div>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Services as a tree for MultiPick (folders first, children indented). */
export function serviceOptions(services) {
  const byParent = new Map();
  services.forEach(s => {
    const p = s.parent ?? null;
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p).push(s);
  });
  const ids = new Set(services.map(s => s.id));
  const out = [];
  const walk = (parent, depth, seen) => {
    (byParent.get(parent) || []).forEach(s => {
      if (seen.has(s.id)) return;
      out.push({ value: s.id, label: s.folder ? `${s.title} (all)` : s.title, indent: depth });
      walk(s.id, depth + 1, new Set([...seen, s.id]));
    });
  };
  walk(null, 0, new Set());
  // services whose parent no longer exists
  services.filter(s => s.parent != null && !ids.has(s.parent)).forEach(s => { if (!out.some(o => o.value === s.id)) out.push({ value: s.id, label: s.title, indent: 0 }); });
  return out;
}

export const LANGS = [
  { value: 'fr', label: 'Français' },
  { value: 'en', label: 'English' },
  { value: 'mg', label: 'Malagasy' },
];

/** Cell text in the preview, per field type. */
export function cellText(value, type) {
  if (value === null || value === undefined || value === '') return '';
  if (type === 'bool') return value ? 'Yes' : 'No';
  if (type === 'datetime') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
  }
  if (type === 'minutes' && typeof value === 'number') return value.toFixed(1);
  if (type === 'percent' && typeof value === 'number') return `${value.toFixed(1)} %`;
  return String(value);
}

export const formatSize = (bytes) => {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};
