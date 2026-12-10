import React, { useRef, useState } from 'react';
import api from '../api';
import { useToast } from './ToastNotification';
import { datedName, downloadCsv, parseCsv, readCsvFile, toCsv } from '../utils/csv';
import './BulkTools.css';

const errorText = (err, fallback) => err?.response?.data?.error || err?.message || fallback;
const ACTIONS = {
  create: { label: 'New', badge: 'badge-success' },
  update: { label: 'Update', badge: 'badge-info' },
};

/**
 * Template / Export / Import CSV buttons for a list page, and the import dialog:
 * choose a file -> dry run (POST <endpoint> { rows, dryRun: true }) shows what each line will
 * do -> confirm -> the valid lines are saved. Backend: helpers/importCommon.js.
 *
 * noun / item: "services" / "Service" (messages / column header)
 * columns: [{ name, help }]   CSV headers, in order (template and export use them)
 * templateRows: rows of example values for the template
 * exportRows: async () => rows (arrays in column order)
 */
const BulkTools = ({ noun, item = 'Item', endpoint, filePrefix, columns, templateRows, exportRows, notes = [], onImported }) => {
  const toast = useToast();
  const fileInput = useRef(null);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState('pick'); // pick | checking | preview | saving | done
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState([]);
  const [report, setReport] = useState(null);
  const [exporting, setExporting] = useState(false);
  const headers = columns.map(c => c.name);

  const downloadTemplate = () => downloadCsv(`${filePrefix}_template.csv`, toCsv(headers, templateRows));

  const doExport = async () => {
    setExporting(true);
    try {
      const data = await exportRows();
      downloadCsv(datedName(filePrefix), toCsv(headers, data));
      toast.success(`${data.length} ${noun} exported`);
    } catch (err) {
      toast.error(errorText(err, 'Export failed'));
    } finally {
      setExporting(false);
    }
  };

  const reset = () => {
    setPhase('pick');
    setFile(null);
    setRows([]);
    setReport(null);
  };

  const close = () => {
    if (phase === 'checking' || phase === 'saving') return;
    setOpen(false);
    reset();
  };

  const send = (dryRun, data) => api.post(endpoint, { rows: data, dryRun }).then(r => r.data);

  const onFile = async (e) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    setFile(chosen);
    setPhase('checking');
    try {
      const { headers: found, rows: parsed } = parseCsv(await readCsvFile(chosen));
      if (!found.length || !parsed.length) throw new Error('The file is empty: it needs a header line and at least one data line');
      const known = new Set(headers.map(h => h.toLowerCase()));
      if (!found.some(h => known.has(h.trim().toLowerCase()))) {
        throw new Error(`No known column. The first line must hold the column names: ${headers.join('; ')}`);
      }
      setRows(parsed);
      setReport(await send(true, parsed));
      setPhase('preview');
    } catch (err) {
      toast.error(errorText(err, 'Could not read the file'));
      reset();
    }
  };

  const confirm = async () => {
    setPhase('saving');
    try {
      const result = await send(false, rows);
      setReport(result);
      setPhase('done');
      const saved = result.summary.create + result.summary.update;
      toast.success(`${saved} ${noun} saved${result.summary.error ? `, ${result.summary.error} line(s) skipped` : ''}`);
      onImported?.();
    } catch (err) {
      toast.error(errorText(err, 'Import failed'));
      setPhase('preview');
    }
  };

  const summary = report?.summary;
  const toSave = summary ? summary.create + summary.update : 0;
  const shown = report ? [...report.results].sort((a, b) => Number(!a.error) - Number(!b.error) || a.row - b.row) : [];

  return (
    <>
      <div className="bulk-tools">
        <button type="button" className="btn btn-ghost" onClick={downloadTemplate} title={`Empty CSV file with the columns and examples for ${noun}`}>Template</button>
        <button type="button" className="btn btn-secondary" onClick={doExport} disabled={exporting}>{exporting ? 'Exporting…' : 'Export'}</button>
        <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>Import CSV…</button>
      </div>

      {open && (
        <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div className="modal bulk-modal" role="dialog" aria-modal="true" aria-labelledby="bulk-title">
            <div className="modal-header">
              <h2 className="modal-title" id="bulk-title">Import {noun}</h2>
              <button type="button" className="modal-close" onClick={close} aria-label="Close">✕</button>
            </div>

            <div className="modal-body">
              {phase === 'pick' && (
                <>
                  <p className="bulk-lead">
                    A CSV file (Excel: <em>CSV UTF-8</em> or <em>CSV (séparateur : point-virgule)</em>) with these columns on the first line.
                    Start from the <button type="button" className="bulk-link" onClick={downloadTemplate}>template</button> or from an export.
                  </p>
                  <table className="table bulk-columns">
                    <tbody>
                      {columns.map(c => (
                        <tr key={c.name}><td><code>{c.name}</code></td><td>{c.help}</td></tr>
                      ))}
                    </tbody>
                  </table>
                  {notes.length > 0 && <ul className="bulk-notes">{notes.map(n => <li key={n}>{n}</li>)}</ul>}
                  <p className="bulk-lead">Nothing is saved before you check the result of each line.</p>
                </>
              )}

              {phase === 'checking' && <div className="bulk-wait"><span className="spinner" /> Checking {file?.name}…</div>}
              {phase === 'saving' && <div className="bulk-wait"><span className="spinner" /> Saving…</div>}

              {(phase === 'preview' || phase === 'done') && summary && (
                <>
                  <div className="bulk-file">{file?.name} · {rows.length} line{rows.length > 1 ? 's' : ''}</div>
                  <div className="bulk-summary">
                    <span className="badge badge-success">{summary.create} new</span>
                    <span className="badge badge-info">{summary.update} updated</span>
                    <span className={`badge ${summary.error ? 'badge-danger' : 'badge-gray'}`}>{summary.error} error{summary.error === 1 ? '' : 's'}</span>
                    {phase === 'done' && <strong className="bulk-done">Import finished</strong>}
                  </div>
                  {phase === 'preview' && summary.error > 0 && (
                    <p className="bulk-warn">Lines with an error are skipped. Fix them in the file and import it again, or import the other lines now.</p>
                  )}
                  <div className="table-container bulk-results">
                    <table className="table">
                      <thead><tr><th>Line</th><th>Action</th><th>{item}</th><th>Details</th></tr></thead>
                      <tbody>
                        {shown.map(r => (
                          <tr key={r.row} className={r.error ? 'is-error' : ''}>
                            <td className="bulk-line">{r.row}</td>
                            <td>
                              {r.error
                                ? <span className="badge badge-danger">Error</span>
                                : <span className={`badge ${ACTIONS[r.action]?.badge}`}>{ACTIONS[r.action]?.label}</span>}
                            </td>
                            <td>{r.label || <span className="bulk-muted">—</span>}</td>
                            <td className={r.error ? 'bulk-error' : 'bulk-muted'}>{r.error || r.warning || ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <div className="modal-footer">
              {phase === 'pick' && (
                <>
                  <button type="button" className="btn btn-ghost" onClick={close}>Cancel</button>
                  <button type="button" className="btn btn-primary" onClick={() => fileInput.current?.click()}>Choose a CSV file…</button>
                </>
              )}
              {phase === 'preview' && (
                <>
                  <button type="button" className="btn btn-ghost" onClick={reset}>Choose another file</button>
                  <button type="button" className="btn btn-primary" disabled={!toSave} onClick={confirm}>
                    {toSave ? `Import ${toSave} line${toSave > 1 ? 's' : ''}` : 'Nothing to import'}
                  </button>
                </>
              )}
              {phase === 'done' && <button type="button" className="btn btn-primary" onClick={close}>Close</button>}
            </div>
            <input ref={fileInput} type="file" accept=".csv,text/csv" hidden onChange={onFile} />
          </div>
        </div>
      )}
    </>
  );
};

export default BulkTools;
