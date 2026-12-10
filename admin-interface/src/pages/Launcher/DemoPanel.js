import React, { useEffect, useState } from 'react';
import api, { getErrorMessage } from '../../api';
import Icon from '../../components/Icon';

/**
 * Demo mode on the start page. The server runs either on the real database or on a separate demo database
 * (a demo agency with 6 months of history and live activity); switching needs an administrator of the
 * current mode, restarts the server and signs everybody out.
 */

/** Current mode from GET /display/health ({ demo: true|false }); null while unknown. */
export function useDemoMode() {
  const [demo, setDemo] = useState(null);
  useEffect(() => {
    let alive = true;
    api.get('/display/health', { timeout: 5000 })
      .then(res => { if (alive) setDemo(!!res.data?.demo); })
      .catch(() => { if (alive) setDemo(null); });
    return () => { alive = false; };
  }, []);
  return demo;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** Waits until the restarted server answers in the wanted mode with its data loaded. */
async function waitForMode(wanted, onTick) {
  const started = Date.now();
  // Give the old process time to stop
  await sleep(2500);
  while (Date.now() - started < 5 * 60 * 1000) {
    onTick(Math.round((Date.now() - started) / 1000));
    try {
      const health = await api.get('/display/health', { timeout: 4000 });
      if (!!health.data?.demo === wanted) {
        await api.get('/services', { timeout: 20000 }); // 200 once the data is loaded
        return true;
      }
    } catch {
      // restarting
    }
    await sleep(2000);
  }
  return false;
}

export const DEMO_ACCOUNTS = [
  { who: 'Administrator', name: 'admin' },
  { who: 'Presenter desk (Guichet 10)', name: 'demo' },
  { who: 'Agents', name: 'Rasoa, Hery, Fara, Tiana, Mamy…' },
];

const DemoPanel = ({ demo }) => {
  const [dialog, setDialog] = useState(null); // { enable, reset }
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);

  if (demo === null) return null; // server not reachable: nothing to switch

  const openDialog = (enable, reset = false) => {
    setDialog({ enable, reset });
    setName(demo ? 'admin' : '');
    setPassword(demo ? 'demo' : '');
    setError('');
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const login = await api.post('/auth/login', { agentName: name.trim(), password });
      const token = login.data?.token;
      if (!token || login.data?.mustChangePassword) {
        throw new Error('Sign in once in the administration to replace the default password first.');
      }
      await api.post('/system/demo', { enabled: dialog.enable, reset: dialog.reset }, { headers: { 'x-auth-token': token } });
      // Every session belongs to one database: this one is over
      localStorage.removeItem('token');
      const ok = await waitForMode(dialog.enable, setSeconds);
      if (!ok) throw new Error('The server did not come back. Check BlitQS Tray or the server log.');
      window.location.assign('/welcome?stay');
    } catch (err) {
      const status = err.response?.status;
      setError(status === 400 ? 'Wrong user name or password.'
        : status === 403 ? 'An administrator account is needed.'
          : err.response ? getErrorMessage(err) : err.message);
      setBusy(false);
    }
  };

  const title = dialog?.reset ? 'Reset the demo data' : dialog?.enable ? 'Start the demo' : 'Leave the demo';

  return (
    <>
      {demo ? (
        <section className="launcher-demo is-on" aria-label="Demo mode">
          <div className="launcher-demo-head">
            <span className="launcher-demo-badge">DEMO MODE</span>
            <span>Demo agency with 6 months of history and live activity. Your real data is not used.</span>
          </div>
          <div className="launcher-demo-accounts">
            {DEMO_ACCOUNTS.map(a => (
              <span key={a.who}><strong>{a.who}:</strong> {a.name}</span>
            ))}
            <span><strong>Password:</strong> demo</span>
          </div>
          <div className="launcher-demo-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => openDialog(true, true)}>
              <Icon name="refresh" /> Reset demo data
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => openDialog(false)}>
              Leave the demo
            </button>
          </div>
        </section>
      ) : (
        <section className="launcher-demo" aria-label="Demo">
          <div className="launcher-demo-head">
            <Icon name="wand" size={20} />
            <span>
              <strong>Demo</strong>: try BlitQS with a demo agency, 6 months of history and live activity.
              Your real data stays untouched.
            </span>
          </div>
          <div className="launcher-demo-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openDialog(true)}>
              Start the demo
            </button>
          </div>
        </section>
      )}

      {dialog && (
        <div className="launcher-modal" role="dialog" aria-modal="true" aria-label={title}>
          <form className="launcher-modal-box" onSubmit={submit}>
            <h3>{title}</h3>
            {busy ? (
              <div className="launcher-demo-wait" role="status">
                <div className="launcher-spinner" aria-hidden="true" />
                <p>
                  The server restarts {dialog.enable ? 'on the demo database' : 'on your real database'}… {seconds} s
                </p>
                {dialog.enable && (
                  <p className="launcher-demo-note">
                    The first time, or after a reset, the demo data is generated: about a minute.
                  </p>
                )}
              </div>
            ) : (
              <>
                <p className="launcher-demo-note">
                  {dialog.enable && !dialog.reset
                    ? 'Sign in with an administrator account. The server restarts on a separate demo database and every user is signed out.'
                    : dialog.reset
                      ? 'The demo database is deleted and generated again (demo data only).'
                      : 'The server restarts on your real database and every user is signed out. Demo administrator: admin / demo.'}
                </p>
                <label>
                  User name
                  <input value={name} onChange={e => setName(e.target.value)} autoFocus required autoComplete="username" />
                </label>
                <label>
                  Password
                  <input type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete="current-password" />
                </label>
                {error && <p className="launcher-demo-error" role="alert">{error}</p>}
                <div className="launcher-modal-actions">
                  <button type="button" className="btn btn-secondary" onClick={() => setDialog(null)}>Cancel</button>
                  <button type="submit" className="btn btn-primary">{title}</button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
    </>
  );
};

export default DemoPanel;
