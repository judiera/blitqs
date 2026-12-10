import React, { useState } from 'react';
import { useToast } from '../../components/ToastNotification';
import { errorText, downloadFile, periodRange, PeriodPicker, LANGS } from './dataToolsCommon';
import { ProBadge, useModules } from '../../modules';

/** Several kinds of data in one file: an Excel workbook (one sheet each) or a ZIP of CSV files. */
export default function DataExport({ meta }) {
  const toast = useToast();
  const [chosen, setChosen] = useState(() => meta.datasets.map(d => d.key));
  const [period, setPeriod] = useState(() => ({ period: 'month', ...periodRange('month') }));
  const { has } = useModules();
  const excel = has('reports'); // Excel workbooks: BlitQS Pro
  const [format, setFormat] = useState(excel ? 'xlsx' : 'zip');
  const [lang, setLang] = useState('fr');
  const [busy, setBusy] = useState(false);

  const activity = meta.datasets.filter(d => d.dated);
  const lists = meta.datasets.filter(d => !d.dated);
  const toggle = (key) => setChosen(c => (c.includes(key) ? c.filter(k => k !== key) : [...c, key]));
  const setAll = (keys, on) => setChosen(c => (on ? [...new Set([...c, ...keys])] : c.filter(k => !keys.includes(k))));

  const run = async () => {
    setBusy(true);
    try {
      const name = await downloadFile('post', '/data-tools/export', {
        datasets: chosen, format, lang, filters: { from: period.from, to: period.to },
      }, `blitqs-data.${format}`);
      toast.success(`${name} downloaded`);
    } catch (err) {
      toast.error(await errorText(err, 'Export failed'));
    } finally {
      setBusy(false);
    }
  };

  const group = (title, help, list) => (
    <div className="dt-export-group">
      <div className="dt-export-group-head">
        <div>
          <strong>{title}</strong>
          <p className="dt-muted">{help}</p>
        </div>
        <div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(list.map(d => d.key), true)}>All</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(list.map(d => d.key), false)}>None</button>
        </div>
      </div>
      {list.map(d => (
        <label key={d.key} className="dt-check dt-check-block">
          <input type="checkbox" checked={chosen.includes(d.key)} onChange={() => toggle(d.key)} />
          <span>
            <strong>{d.label}</strong>
            <span className="dt-muted"> — {d.description}</span>
          </span>
        </label>
      ))}
    </div>
  );

  const anyDated = chosen.some(k => activity.some(d => d.key === k));

  return (
    <div className="card dt-card">
      <div className="dt-card-head">
        <h2>Export data</h2>
        <p className="dt-muted">All the columns of each kind of data, for archiving or for analysis in Excel.{has('reports') && ' Use Reports to choose columns, filters and totals.'}</p>
      </div>
      <div className="dt-export">
        <div>
          {group('Activity', 'Tickets and what happened to them during the period.', activity)}
          {group('Configuration lists', 'As they are now (no period).', lists)}
        </div>
        <div className="dt-export-side">
          <div className={anyDated ? '' : 'dt-disabled'}>
            <span className="dt-section-title">Period (activity)</span>
            <PeriodPicker value={period} onChange={setPeriod} />
          </div>
          <span className="dt-section-title">File</span>
          <label className={`dt-check dt-check-block ${excel ? '' : 'dt-disabled'}`} title={excel ? undefined : 'Part of BlitQS Pro'}>
            <input type="radio" name="dt-format" checked={format === 'xlsx'} disabled={!excel} onChange={() => setFormat('xlsx')} />
            <span><strong>Excel workbook (.xlsx){!excel && <> <ProBadge /></>}</strong><span className="dt-muted"> — one sheet per kind of data, numbers and dates ready to calculate</span></span>
          </label>
          <label className="dt-check dt-check-block">
            <input type="radio" name="dt-format" checked={format === 'zip'} onChange={() => setFormat('zip')} />
            <span><strong>CSV files (.zip)</strong><span className="dt-muted"> — one CSV per kind of data (separator ;), for other software</span></span>
          </label>
          <label className="dt-field">
            <span className="dt-field-label">Service names in</span>
            <select className="form-select" value={lang} onChange={(e) => setLang(e.target.value)}>
              {LANGS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
          </label>
          <button type="button" className="btn btn-primary" disabled={busy || !chosen.length} onClick={run}>
            {busy ? 'Preparing the file…' : `Export ${chosen.length} kind${chosen.length === 1 ? '' : 's'} of data`}
          </button>
          <p className="dt-help">Passwords are never exported. A long period can take some seconds.</p>
        </div>
      </div>
    </div>
  );
}
