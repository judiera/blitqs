import React, { useState } from 'react';
import './ScreenPicker.css';

/*
 * Display screens of a counter: "All screens", or one or more screen numbers.
 * Value format (as stored by the backend): "1,3", or null for all screens.
 */

export const screenIds = (value) => String(value ?? '').split(/[\s,;]+/).filter(v => /^\d+$/.test(v) && v !== '0');
const toValue = (ids) => {
  const list = [...new Set(ids.map(v => String(Number(v))))].sort((a, b) => Number(a) - Number(b));
  return list.length ? list.join(',') : null;
};

/** "All screens" or "Screen 1 (Main hall), Screen 3". */
export function screensLabel(value, screens = []) {
  const ids = screenIds(value);
  if (!ids.length) return 'All screens';
  return ids.map(id => {
    const name = screens.find(s => String(s.screenId) === id)?.name;
    return name ? `${id} · ${name}` : `Screen ${id}`;
  }).join(', ');
}

/**
 * props: screens [{ screenId, name }] (GET /display-configs/screens), value, onChange(value),
 *        disabled, allowOther (type a number not in the list), ariaLabel
 */
export default function ScreenPicker({ screens = [], value, onChange, disabled, allowOther = true, ariaLabel = 'Display screens' }) {
  const [other, setOther] = useState('');
  const selected = screenIds(value);
  const known = screens.map(s => String(s.screenId)).filter(id => id !== '0');
  const ids = [...new Set([...known, ...selected])].sort((a, b) => Number(a) - Number(b));
  const nameOf = (id) => screens.find(s => String(s.screenId) === id)?.name;

  const toggle = (id) => onChange(toValue(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]));
  const addOther = () => {
    const id = other.trim();
    if (/^\d{1,4}$/.test(id) && id !== '0') onChange(toValue([...selected, id]));
    setOther('');
  };

  return (
    <div className="screen-picker" role="group" aria-label={ariaLabel}>
      <button type="button" className={`sp-chip ${selected.length === 0 ? 'is-on' : ''}`} disabled={disabled}
        aria-pressed={selected.length === 0} onClick={() => onChange(null)} title="Calls of this counter are shown on every screen">
        All screens
      </button>
      {ids.map(id => (
        <button type="button" key={id} className={`sp-chip ${selected.includes(id) ? 'is-on' : ''}`} disabled={disabled}
          aria-pressed={selected.includes(id)} onClick={() => toggle(id)}>
          <strong>{id}</strong>{nameOf(id) ? <span>{nameOf(id)}</span> : null}
        </button>
      ))}
      {allowOther && (
        <input className="sp-other" inputMode="numeric" placeholder="+ No." aria-label="Add a screen number" disabled={disabled}
          value={other} onChange={(e) => setOther(e.target.value.replace(/\D/g, '').slice(0, 4))}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOther(); } }} onBlur={addOther} />
      )}
    </div>
  );
}
