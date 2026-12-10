import React, { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../api';
import { useToast } from '../../components/ToastNotification';
import { errorText, downloadFile, formatSize } from './dataToolsCommon';

const dateTime = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const reasonOf = (name) => {
  const m = /-(before-[a-z]+|manual)\.zip$/.exec(name);
  const map = {
    'before-today': "Before “Reset today's queue”", 'before-history': 'Before “Clear ticket history”',
    'before-preferences': 'Before “Reset preferences”', 'before-factory': 'Before “Factory reset”',
    'before-import': 'Before a configuration import', 'before-restore': 'Before a restore', manual: 'Backup made by hand',
  };
  return m ? map[m[1]] || m[1] : '';
};

/** Configuration export / import (whole site in one .zip) and the backups folder. */
export default function ConfigTransfer() {
  const toast = useToast();
  const fileInput = useRef(null);
  const [withFiles, setWithFiles] = useState(true);
  const [withTickets, setWithTickets] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [file, setFile] = useState(null);
  const [plan, setPlan] = useState(null);
  const [checking, setChecking] = useState(false);
  const [restoreTickets, setRestoreTickets] = useState(false);
  const [confirmWord, setConfirmWord] = useState('');
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState(null);

  const [backups, setBackups] = useState({ folder: '', backups: [] });
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(null); // { name, word }

  const loadBackups = useCallback(async () => {
    try {
      const res = await api.get('/data-tools/backups');
      setBackups(res.data);
    } catch { /* keep the list */ }
  }, []);
  useEffect(() => { loadBackups(); }, [loadBackups]);

  const exportConfig = async () => {
    setExporting(true);
    try {
      const name = await downloadFile('get', `/data-tools/config/export?files=${withFiles ? 1 : 0}&tickets=${withTickets ? 1 : 0}`, undefined, 'blitqs-config.zip');
      toast.success(`${name} downloaded`);
    } catch (err) {
      toast.error(await errorText(err, 'Export failed'));
    } finally {
      setExporting(false);
    }
  };

  const check = async (f) => {
    setFile(f);
    setPlan(null);
    setImported(null);
    setConfirmWord('');
    if (!f) return;
    setChecking(true);
    try {
      const form = new FormData();
      form.append('file', f);
      form.append('dryRun', '1');
      const res = await api.post('/data-tools/config/import', form);
      setPlan(res.data);
      setRestoreTickets(false);
    } catch (err) {
      toast.error(await errorText(err, 'This file cannot be read'));
      setFile(null);
    } finally {
      setChecking(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const runImport = async () => {
    setImporting(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('dryRun', '0');
      form.append('tickets', restoreTickets ? '1' : '0');
      form.append('confirm', confirmWord);
      const res = await api.post('/data-tools/config/import', form);
      setImported(res.data);
      setPlan(null);
      setFile(null);
      toast.success('Configuration imported');
      loadBackups();
    } catch (err) {
      toast.error(await errorText(err, 'Import failed'));
    } finally {
      setImporting(false);
    }
  };

  const backupNow = async () => {
    setBackingUp(true);
    try {
      const res = await api.post('/data-tools/backups', {});
      toast.success(`Backup ${res.data.name} saved`);
      loadBackups();
    } catch (err) {
      toast.error(await errorText(err, 'Backup failed'));
    } finally {
      setBackingUp(false);
    }
  };

  const restore = async () => {
    const { name, word } = restoring;
    setRestoring({ ...restoring, busy: true });
    try {
      await api.post(`/data-tools/backups/${encodeURIComponent(name)}/restore`, { confirm: word });
      toast.success('Backup restored. Reload the page to see the restored data.');
      setRestoring(null);
      loadBackups();
    } catch (err) {
      toast.error(await errorText(err, 'Restore failed'));
      setRestoring({ ...restoring, busy: false });
    }
  };

  const download = async (name) => {
    try {
      await downloadFile('get', `/data-tools/backups/${encodeURIComponent(name)}`, undefined, name);
    } catch (err) {
      toast.error(await errorText(err, 'Download failed'));
    }
  };

  const m = plan?.manifest;

  return (
    <div className="dt-stack">
      <div className="dt-grid2">
        <div className="card dt-card">
          <div className="dt-card-head">
            <h2>Export the configuration</h2>
            <p className="dt-muted">
              One .zip file with the whole set-up: services, SLA, counters, agents, wrap-up codes, preferences, screen layouts,
              news, emergency alerts and tokens. Import it on another BlitQS server to set it up the same way, or keep it as a copy.
            </p>
          </div>
          <label className="dt-check dt-check-block">
            <input type="checkbox" checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)} />
            <span><strong>Include the files</strong><span className="dt-muted"> — logo, screen media and service pictures (videos over 300 MB are left out)</span></span>
          </label>
          <label className="dt-check dt-check-block">
            <input type="checkbox" checked={withTickets} onChange={(e) => setWithTickets(e.target.checked)} />
            <span><strong>Include the ticket history</strong><span className="dt-muted"> — a complete copy of the site</span></span>
          </label>
          <div className="alert alert-warning dt-small">
            The file holds the agents' passwords (encrypted), so that accounts keep working after an import. Keep it in a safe place.
          </div>
          <div>
            <button type="button" className="btn btn-primary" disabled={exporting} onClick={exportConfig}>{exporting ? 'Preparing…' : 'Download the configuration'}</button>
          </div>
        </div>

        <div className="card dt-card">
          <div className="dt-card-head">
            <h2>Import a configuration</h2>
            <p className="dt-muted">
              Replaces this server's set-up with the one in the file. A backup of the current set-up is saved first.
              Tickets stay unless you choose to restore the tickets of the file too.
            </p>
          </div>
          <input ref={fileInput} type="file" accept=".zip,application/zip" hidden onChange={(e) => check(e.target.files?.[0] || null)} />
          <div>
            <button type="button" className="btn btn-secondary" disabled={checking || importing} onClick={() => fileInput.current?.click()}>
              {checking ? 'Reading the file…' : 'Choose a BlitQS .zip file…'}
            </button>
          </div>

          {plan && (
            <div className="dt-plan">
              <p>
                <strong>{file?.name}</strong><br />
                <span className="dt-muted">
                  Made {m.createdAt ? dateTime(m.createdAt) : '?'} from database {m.database || '?'}{m.demo ? ' (demo)' : ''}.
                </span>
              </p>
              <table className="table dt-table dt-plan-table">
                <thead><tr><th>Data</th><th className="is-number">Now</th><th className="is-number">After import</th></tr></thead>
                <tbody>
                  {plan.tables.filter(t => !['Ticket', 'TicketHistory', 'TicketData', 'TicketComment', 'TicketWrapUpCode'].includes(t.table) || restoreTickets).map(t => (
                    <tr key={t.table} className={t.current !== t.incoming ? 'is-changed' : ''}>
                      <td>{t.label}</td><td className="is-number">{t.current}</td><td className="is-number">{t.incoming}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {Object.keys(plan.files || {}).length > 0 && (
                <p className="dt-muted">Files added or replaced: {Object.entries(plan.files).map(([k, v]) => `${v} ${k}`).join(', ')}.</p>
              )}
              {plan.includesTickets && (
                <label className="dt-check dt-check-block">
                  <input type="checkbox" checked={restoreTickets} onChange={(e) => setRestoreTickets(e.target.checked)} />
                  <span><strong>Also replace the tickets</strong><span className="dt-muted"> — this server's ticket history is replaced by the file's</span></span>
                </label>
              )}
              <label className="dt-field">
                <span className="dt-field-label">Type IMPORT to confirm</span>
                <input className="form-input dt-confirm" value={confirmWord} onChange={(e) => setConfirmWord(e.target.value)} placeholder="IMPORT" />
              </label>
              <div className="dt-inline">
                <button type="button" className="btn btn-danger" disabled={importing || confirmWord.trim().toUpperCase() !== 'IMPORT'} onClick={runImport}>
                  {importing ? 'Importing…' : 'Replace the configuration'}
                </button>
                <button type="button" className="btn btn-ghost" disabled={importing} onClick={() => { setPlan(null); setFile(null); }}>Cancel</button>
              </div>
            </div>
          )}

          {imported && (
            <div className="alert alert-success">
              Imported: {imported.restored.map(r => `${r.rows} ${r.label.toLowerCase()}`).join(', ')}{imported.files ? `, ${imported.files} files` : ''}.
              The previous set-up was saved as {imported.backup.name}.
              <div className="dt-inline"><button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>Reload the page</button></div>
            </div>
          )}
        </div>
      </div>

      <div className="card dt-card">
        <div className="dt-card-head dt-card-head-row">
          <div>
            <h2>Backups</h2>
            <p className="dt-muted">
              Saved automatically before every reset, import and restore, on the server in <code>{backups.folder}</code>.
              A backup holds the set-up and the tickets (not the media files).
            </p>
          </div>
          <button type="button" className="btn btn-secondary" disabled={backingUp} onClick={backupNow}>{backingUp ? 'Saving…' : 'Back up now'}</button>
        </div>
        {backups.backups.length === 0 ? (
          <p className="dt-muted">No backup yet.</p>
        ) : (
          <div className="table-container dt-table-wrap">
            <table className="table dt-table">
              <thead><tr><th>Date</th><th>Why</th><th>Contents</th><th className="is-number">Size</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {backups.backups.map(b => (
                  <tr key={b.name}>
                    <td title={b.name}>{dateTime(b.createdAt)}</td>
                    <td>{reasonOf(b.name)}</td>
                    <td>{b.kind === 'full' ? 'Set-up and tickets' : 'Set-up'}</td>
                    <td className="is-number">{formatSize(b.size)}</td>
                    <td className="dt-actions-cell">
                      {restoring?.name === b.name ? (
                        <span className="dt-inline">
                          <input className="form-input dt-confirm-sm" autoFocus placeholder="RESTORE" value={restoring.word} onChange={(e) => setRestoring({ ...restoring, word: e.target.value })} />
                          <button type="button" className="btn btn-danger btn-sm" disabled={restoring.busy || restoring.word.trim().toUpperCase() !== 'RESTORE'} onClick={restore}>{restoring.busy ? 'Restoring…' : 'Restore'}</button>
                          <button type="button" className="btn btn-ghost btn-sm" disabled={restoring.busy} onClick={() => setRestoring(null)}>Cancel</button>
                        </span>
                      ) : (
                        <span className="dt-inline">
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => download(b.name)}>Download</button>
                          <button type="button" className="btn btn-ghost btn-sm" title="Replace the set-up and the tickets with this backup (type RESTORE)" onClick={() => setRestoring({ name: b.name, word: '' })}>Restore…</button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
