import React, { useState, useEffect } from 'react';
import api from '../api';
import './ConnectedScreensWidget.css';

/**
 * ConnectedScreensWidget
 * Reusable component to display connected display screens across any admin page
 * 
 * Usage:
 * <ConnectedScreensWidget />
 * 
 * Optional props:
 * - compact: boolean (default: false) - Show compact version with just count
 * - autoRefresh: boolean (default: true) - Auto-refresh every 10 seconds
 * - refreshInterval: number (default: 10000) - Refresh interval in milliseconds
 */
const ConnectedScreensWidget = ({
  compact = false,
  autoRefresh = true,
  refreshInterval = 10000
}) => {
  const [screens, setScreens] = useState([]);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(!compact);

  const loadScreens = async () => {
    try {
      setLoading(true);
      const response = await api.get('/system/connected-screens');
      setScreens(response.data.screens || []);
    } catch (error) {
      console.error('Failed to load connected screens:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadScreens();

    if (autoRefresh) {
      const interval = setInterval(loadScreens, refreshInterval);
      return () => clearInterval(interval);
    }
  }, [autoRefresh, refreshInterval]);

  if (compact) {
    return (
      <div className="connected-screens-compact">
        <button
          className="compact-button"
          onClick={() => {
            setExpanded(!expanded);
            if (!expanded) loadScreens();
          }}
          title="Connected display screens"
        >
          <span className="icon">📺</span>
          <span className="count">{screens.length}</span>
        </button>

        {expanded && (
          <div className="compact-dropdown">
            <div className="dropdown-header">
              <h4>Connected Screens</h4>
              <button
                className="close-btn"
                onClick={() => setExpanded(false)}
              >
                ✕
              </button>
            </div>

            {screens.length === 0 ? (
              <div className="empty-message">No connected screens</div>
            ) : (
              <div className="screens-list">
                {screens.map((screen, idx) => (
                  <div key={idx} className="screen-item">
                    <div className="screen-ip">
                      <code>{screen.ip}</code>
                    </div>
                    <div className="screen-time">
                      {screen.connectedDurationSec}s
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="connected-screens-widget">
      <div className="widget-header">
        <h3>📺 Connected Display Screens ({screens.length})</h3>
        <button
          onClick={loadScreens}
          disabled={loading}
          className="btn btn-outline"
          title="Refresh screen list"
        >
          {loading ? '↻ Refreshing...' : '↻ Refresh List'}
        </button>
      </div>

      {screens.length === 0 ? (
        <div className="widget-empty">No connected screens</div>
      ) : (
        <div className="screens-container">
          <table className="screens-info-table">
            <thead>
              <tr>
                <th>IP Address</th>
                <th>Connected Since</th>
                <th>Last Heartbeat</th>
                <th className="text-center">Duration</th>
                <th className="text-center">Status</th>
              </tr>
            </thead>
            <tbody>
              {screens.map((screen, idx) => (
                <tr key={idx}>
                  <td className="ip-cell">
                    <code>{screen.ip}</code>
                  </td>
                  <td>{new Date(screen.connectedAt).toLocaleString()}</td>
                  <td>{new Date(screen.lastHeartbeat).toLocaleString()}</td>
                  <td className="text-center">{screen.connectedDurationSec}s</td>
                  <td className="text-center">
                    <span className="status-online">● Online</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default ConnectedScreensWidget;
