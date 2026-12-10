import React, { useState, useEffect, useCallback } from 'react';
import api from '../../api';
import './SystemControl.css';

// Services are started/stopped by the BlitQS Tray app on the server (blitqs_tray/).
// This page only shows their status, so the two never fight over the same processes.
const SERVICES = [
  { key: 'backend', name: 'Backend API' },
  { key: 'admin', name: 'Admin Interface' },
  { key: 'touchscreen', name: 'Touchscreen Kiosk' },
  { key: 'screen', name: 'Display Screen' },
  { key: 'printService', name: 'Print Service' },
  { key: 'voice', name: 'Voice Service (SAPI)' }
];

const SystemControl = () => {
  const [status, setStatus] = useState({});
  const [lastChecked, setLastChecked] = useState(null);
  const [error, setError] = useState('');
  const [connectedScreens, setConnectedScreens] = useState([]);

  const loadStatus = useCallback(async () => {
    try {
      const response = await api.get('/system/status');
      setStatus(response.data || {});
      setLastChecked(new Date());
      setError('');
    } catch (err) {
      setError(`Could not load service status: ${err.response?.data?.error || err.message}`);
    }
  }, []);

  const loadConnectedScreens = useCallback(async () => {
    try {
      const response = await api.get('/system/connected-screens');
      setConnectedScreens(response.data.screens || []);
    } catch (err) {
      console.error('Failed to load connected screens:', err);
    }
  }, []);

  useEffect(() => {
    loadStatus();
    loadConnectedScreens();
    const interval = setInterval(loadStatus, 5000);
    return () => clearInterval(interval);
  }, [loadStatus, loadConnectedScreens]);

  const runningCount = SERVICES.filter(svc => status[svc.key]?.running).length;

  return (
    <div className="page system-control">
      <div className="page-header">
        <div>
          <h1 className="page-title">System Status</h1>
          <p className="page-subtitle">
            {runningCount}/{SERVICES.length} services running
            {lastChecked && ` · checked ${lastChecked.toLocaleTimeString()}`}
          </p>
        </div>
        <div className="page-actions">
          <button onClick={() => { loadStatus(); loadConnectedScreens(); }} className="btn btn-outline">
            ↻ Refresh
          </button>
        </div>
      </div>

      <div className="alert alert-info">
        Services are started, stopped and restarted from <strong>BlitQS Tray</strong> on the server
        (the “Q” icon in the Windows notification area). It also restarts crashed services and keeps their logs.
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="services-grid">
        {SERVICES.map(svc => {
          const info = status[svc.key];
          const isRunning = info?.running;

          return (
            <div key={svc.key} className={`service-card ${isRunning ? 'running' : 'stopped'}`}>
              <div className="service-header">
                <h3>{svc.name}</h3>
                <span className={`status-badge ${isRunning ? 'running' : 'stopped'}`}>
                  {info ? (isRunning ? 'Running' : 'Stopped') : '…'}
                </span>
              </div>
              {info && (
                <div className="service-info">
                  <p><strong>Port:</strong> {info.port}</p>
                  <p><strong>URL:</strong>{' '}
                    <a href={`http://${window.location.hostname}:${info.port}`} target="_blank" rel="noopener noreferrer">
                      http://{window.location.hostname}:{info.port}
                    </a>
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="connected-screens-section">
        <div className="section-header">
          <h2>📺 Connected Display Screens</h2>
          <button onClick={loadConnectedScreens} className="btn btn-outline">
            ↻ Refresh Screens
          </button>
        </div>

        {connectedScreens.length === 0 ? (
          <div className="empty-state">No connected screens</div>
        ) : (
          <div className="screens-table">
            <table>
              <thead>
                <tr>
                  <th>IP Address</th>
                  <th>Connected Since</th>
                  <th>Last Heartbeat</th>
                  <th>Duration (sec)</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {connectedScreens.map((screen, idx) => (
                  <tr key={idx}>
                    <td className="ip-cell">
                      <code>{screen.ip}</code>
                    </td>
                    <td>{new Date(screen.connectedAt).toLocaleString()}</td>
                    <td>{new Date(screen.lastHeartbeat).toLocaleString()}</td>
                    <td className="center">{screen.connectedDurationSec}s</td>
                    <td className="center">
                      <span className="status-badge online">
                        ● {screen.status}
                      </span>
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
};

export default SystemControl;
