import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Platform } from '../lib/api';
import { ErrorNote } from '../components/Feedback';

export function AddDevice() {
  const [platform, setPlatform] = useState<Platform>('android');
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = code ? Math.max(0, Math.floor((Date.parse(code.expiresAt) - now) / 1000)) : 0;

  async function create() {
    setErr(null);
    try { setCode(await api.post('/enrollments', { platform })); } catch (e) { setErr(e); }
  }

  return (
    <main className="main narrow">
      <Link to="/" className="small" style={{ fontWeight: 500, textDecoration: 'none' }}>← All devices</Link>
      <div className="titles"><h1>Add a device</h1><p className="muted">Do this on the device you want to add. Kosh only ever reports to the account that adds it.</p></div>
      <ErrorNote error={err} />
      <section className="card" aria-labelledby="step1">
        <h2 id="step1">1. Choose the device type</h2>
        <fieldset style={{ border: 'none', padding: 0, margin: 0, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <legend className="visually-hidden">Device type</legend>
          {(['android', 'windows'] as const).map((p) => (
            <label key={p} className="btn" style={platform === p ? { borderColor: 'var(--action)', background: 'var(--action-soft)', color: 'var(--action-soft-ink)' } : undefined}>
              <input type="radio" name="platform" value={p} checked={platform === p} onChange={() => { setPlatform(p); setCode(null); }} className="visually-hidden" />
              {p === 'android' ? 'Android phone or tablet' : 'Windows PC'}
            </label>
          ))}
        </fieldset>
      </section>
      <section className="card" aria-labelledby="step2">
        <h2 id="step2">2. Install the Kosh agent</h2>
        {platform === 'android' ? (
          <p className="muted">Install <strong>Kosh</strong> from Google Play on the phone. Kosh shows a notification at all times while it runs, and you can uninstall it whenever you like.</p>
        ) : (
          <p className="muted">Download and run the Kosh installer on the PC. Kosh shows an icon in the system tray while it runs.</p>
        )}
        <p className="small muted">Store listings go live after Google Play review and Windows code signing. Until then, developers can build the agents from the source in <code>agents/</code>.</p>
      </section>
      <section className="card" aria-labelledby="step3">
        <h2 id="step3">3. Enter this code in the agent</h2>
        {!code || left === 0 ? (
          <div className="actions">
            <button type="button" className="btn primary" onClick={create}>{code ? 'Create a new code' : 'Create code'}</button>
            {code && <span className="small muted" role="status">That code expired.</span>}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 360 }}>
            <div className="code-display num" aria-label={`Enrollment code ${code.code.split('').join(' ')}`}>{code.code}</div>
            <span className="small muted" role="timer" aria-live="off">Works once, for {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} more.</span>
            <p className="small muted">After you enter it, the agent asks what to share. Then the device appears on your <Link to="/">overview</Link>.</p>
          </div>
        )}
      </section>
    </main>
  );
}
