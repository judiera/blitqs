import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../api';
import { errorText } from './dataToolsCommon';
import DataExport from './DataExport';
import ConfigTransfer from './ConfigTransfer';
import { pro, useModules } from '../../modules';
import './DataTools.css';

const CORE_TABS = [
  { id: 'export', label: 'Export data', Component: DataExport, needsMeta: true },
  { id: 'config', label: 'Configuration & backups', Component: ConfigTransfer },
];

/**
 * Data tools (admin): data exports, configuration export / import with backups. BlitQS Pro adds
 * the report builder and the reset utility (src/pro). Backend: routes/dataTools.js.
 */
export default function DataTools() {
  const [params, setParams] = useSearchParams();
  const modules = useModules();
  const proTabs = (pro?.dataToolsTabs || []).filter(t => modules.has(t.module));
  const TABS = [...proTabs.filter(t => t.first), ...CORE_TABS, ...proTabs.filter(t => !t.first)];
  const tab = TABS.some(t => t.id === params.get('tab')) ? params.get('tab') : TABS[0].id;
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    api.get('/data-tools/datasets')
      .then(res => { if (alive) setMeta(res.data); })
      .catch(async err => { if (alive) setError(await errorText(err, 'The data tools could not be loaded')); });
    return () => { alive = false; };
  }, []);

  return (
    <div className="page dt-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Data tools</h1>
          <p className="page-subtitle">{proTabs.length ? 'Reports, data exports, configuration transfer, backups and resets.' : 'Data exports, configuration transfer and backups.'}</p>
        </div>
      </div>

      <div className="dt-tabs" role="tablist">
        {TABS.map(t => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id}
            className={`dt-tab ${tab === t.id ? 'is-active' : ''} ${t.danger ? 'is-reset' : ''}`}
            onClick={() => setParams(t.id === TABS[0].id ? {} : { tab: t.id })}>
            {t.label}
          </button>
        ))}
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {!meta && !error && <div className="dt-muted">Loading…</div>}
      {TABS.filter(t => t.id === tab && (!t.needsMeta || meta)).map(({ id, Component }) => <Component key={id} meta={meta} />)}
    </div>
  );
}
