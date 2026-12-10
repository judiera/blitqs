import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api, { decodeToken, setAuthToken } from '../../api';
import appBuild from '../../appBuild';
import './Login.css';

const messageOf = (err, fallback) => {
  const msg = err.response?.data?.error || err.response?.data || err.message;
  return typeof msg === 'string' && msg ? msg : fallback;
};

const Login = ({ onLogin }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // Signed in with a default password: { token } until a new password is chosen
  const [pending, setPending] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Where the start page (or a deep link) wants to go after sign-in; in-app paths only.
  const rawNext = searchParams.get('next');
  const next = rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : null;
  const target = next === '/agent/caller' ? 'Agent' : next === '/' ? 'Administration' : null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await api.post('/auth/login', { agentName: username, password });
      const token = res.data.token;
      if (!token) {
        setError('Invalid response from server');
        return;
      }
      if (res.data.mustChangePassword) {
        setPending({ token });
        return;
      }
      finish(token);
    } catch (err) {
      setError(messageOf(err, 'Login failed. Please check your credentials.'));
    } finally {
      setLoading(false);
    }
  };

  const finish = (token) => {
    const role = decodeToken(token)?.role || 'agent';
    localStorage.setItem('token', token);
    localStorage.setItem('agentName', username);
    if (onLogin) {
      onLogin(token, role);
    } else {
      setAuthToken(token);
    }
    navigate(next || (role === 'admin' ? '/' : '/agent/caller'), { replace: true });
  };

  const handleNewPassword = async (e) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirm) {
      setError('The two passwords are different');
      return;
    }
    setLoading(true);
    try {
      const res = await api.put('/auth/password', { currentPassword: password, newPassword },
        { headers: { 'x-auth-token': pending.token } });
      finish(res.data.token);
    } catch (err) {
      setError(messageOf(err, 'Password change failed'));
    } finally {
      setLoading(false);
    }
  };

  if (pending) {
    return (
      <div className="login-container">
        <div className="login-box">
          <div className="login-header">
            <h1>Choose a new password</h1>
            <p>{username} still has the default password. Choose your own to continue.</p>
          </div>
          <form onSubmit={handleNewPassword}>
            <div className="form-group">
              <label htmlFor="new-password">New password</label>
              <input id="new-password" type="password" value={newPassword} autoFocus required minLength={6}
                autoComplete="new-password" onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 6 characters" />
            </div>
            <div className="form-group">
              <label htmlFor="confirm-password">Confirm</label>
              <input id="confirm-password" type="password" value={confirm} required minLength={6}
                autoComplete="new-password" onChange={(e) => setConfirm(e.target.value)} />
            </div>
            {error && <div className="error-message">{error}</div>}
            <button type="submit" disabled={loading} className="login-btn">
              {loading ? 'Saving…' : 'Save and continue'}
            </button>
          </form>
          <div className="login-version">{appBuild.label}</div>
          <div className="login-footer">
            <button type="button" className="login-back" onClick={() => { setPending(null); setPassword(''); setError(''); }}>
              ← Back to sign in
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="login-container">
      <div className="login-box">
        <div className="login-header">
          <h1>Sign in</h1>
          <p>{target ? `${target} · BlitQS` : 'BlitQS · Queue Management System'}</p>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="username">Username</label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter your username"
              required
              autoFocus
            />
          </div>
          <div className="form-group">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              required
            />
          </div>
          {error && <div className="error-message">{error}</div>}
          <button type="submit" disabled={loading} className="login-btn">
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <div className="login-footer">
          <Link to="/welcome?stay" className="login-back">← Back to start page</Link>
        </div>
        <div className="login-version">{appBuild.label}</div>
      </div>
    </div>
  );
};

export default Login;
