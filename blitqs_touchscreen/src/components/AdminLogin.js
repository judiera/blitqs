import React, { useState } from 'react';
import api from '../api';
import './Settings.css';

// Decode a JWT payload (no verification; the backend verifies on every request)
function decodeToken(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload));
  } catch {
    return null;
  }
}

// Admin login gate for kiosk Settings. The token is handed to the parent and
// kept in memory only, so a page reload or closing Settings locks it again.
function AdminLogin({ onSuccess, onClose }) {
  const [agentName, setAgentName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.post('/auth/login', { agentName, password });
      const token = res.data?.token;
      const claims = token ? decodeToken(token) : null;
      if (!claims) {
        setError('Unexpected response from server.');
      } else if (res.data?.mustChangePassword) {
        setError('This account still has its default password. Sign in to the administration (port 3001) once to choose a new one.');
      } else if (claims.role !== 'admin') {
        setError('An administrator account is required.');
      } else {
        onSuccess(token, claims.exp ? claims.exp * 1000 : Date.now() + 60 * 60 * 1000);
        return;
      }
    } catch (err) {
      setError(err.response ? 'Invalid username or password.' : 'Cannot reach the server.');
    } finally {
      setPassword('');
      setBusy(false);
    }
  };

  return (
    <div className="ts-settings-overlay" onClick={onClose}>
      <div className="ts-settings-modal ts-admin-login" onClick={(e) => e.stopPropagation()}>
        <div className="ts-settings-header">
          <h2>🔒 Administrator login</h2>
          <button className="ts-settings-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <form className="ts-admin-login-form" onSubmit={handleSubmit}>
          <label htmlFor="ts-admin-user">Username</label>
          <input
            id="ts-admin-user"
            type="text"
            autoComplete="off"
            value={agentName}
            onChange={(e) => setAgentName(e.target.value)}
            required
            autoFocus
          />
          <label htmlFor="ts-admin-pass">Password</label>
          <input
            id="ts-admin-pass"
            type="password"
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {error && <div className="ts-admin-login-error" role="alert">{error}</div>}
          <div className="ts-admin-login-actions">
            <button type="button" className="ts-admin-login-cancel" onClick={onClose}>Cancel</button>
            <button type="submit" className="ts-admin-login-submit" disabled={busy}>
              {busy ? 'Checking…' : 'Unlock settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default AdminLogin;
