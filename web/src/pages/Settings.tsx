import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useAuth } from '../lib/auth';
import { ago, browserLabel } from '../lib/format';
import { ErrorNote, Loading, useToast } from '../components/Feedback';

export function Settings() {
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  return (
    <main className="main narrow">
      <div className="titles"><h1>Settings</h1><p className="muted">{user?.email}</p></div>
      <Profile />
      <TwoStep />
      <Password />
      <Sessions />
      <div><button type="button" className="btn" onClick={async () => { await signOut(); nav('/signin'); }}>Sign out</button></div>
    </main>
  );
}

function Profile() {
  const { user, refresh } = useAuth();
  const [name, setName] = useState(user?.displayName ?? '');
  const [err, setErr] = useState<unknown>(null);
  const toast = useToast();
  async function save(e: FormEvent) {
    e.preventDefault(); setErr(null);
    try { await api.patch('/auth/me', { displayName: name }); await refresh(); toast('Name saved'); } catch (e2) { setErr(e2); }
  }
  return (
    <section className="card" aria-labelledby="profile-h">
      <h2 id="profile-h">Profile</h2>
      <form onSubmit={save} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div className="field" style={{ flex: '1 1 240px' }}><label htmlFor="dn">Your name</label><input id="dn" className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></div>
        <button type="submit" className="btn">Save name</button>
      </form>
      <ErrorNote error={err} />
    </section>
  );
}

function TwoStep() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [setup, setSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [disabling, setDisabling] = useState(false);

  async function start() { setErr(null); try { setSetup(await api.post('/auth/mfa/setup')); } catch (e) { setErr(e); } }
  async function enable(e: FormEvent) {
    e.preventDefault(); setErr(null);
    try { await api.post('/auth/mfa/enable', { code }); setSetup(null); setCode(''); await refresh(); toast('Two-step verification is on'); } catch (e2) { setErr(e2); }
  }
  async function disable(e: FormEvent) {
    e.preventDefault(); setErr(null);
    try { await api.post('/auth/mfa/disable', { code, password }); setDisabling(false); setCode(''); setPassword(''); await refresh(); toast('Two-step verification is off'); } catch (e2) { setErr(e2); }
  }
  const msg = err instanceof ApiError ? (err.fields[0]?.message ?? err.message) : null;
  return (
    <section className="card" aria-labelledby="mfa-h">
      <h2 id="mfa-h">Two-step verification</h2>
      {user?.mfaEnabled ? (
        <>
          <p className="small"><span style={{ color: 'var(--good)', fontWeight: 600 }}>On.</span> <span className="muted">Signing in needs your password and a code from your authenticator app.</span></p>
          {!disabling ? <div><button type="button" className="btn danger" onClick={() => setDisabling(true)}>Turn off</button></div> : (
            <form onSubmit={disable} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 360 }}>
              <div className="field"><label htmlFor="mfa-pw">Password</label><input id="mfa-pw" type="password" className="input" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
              <div className="field"><label htmlFor="mfa-code-off">Current code</label><input id="mfa-code-off" className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></div>
              <div className="actions"><button type="submit" className="btn danger">Turn off two-step verification</button><button type="button" className="btn" onClick={() => setDisabling(false)}>Cancel</button></div>
            </form>
          )}
        </>
      ) : !setup ? (
        <>
          <p className="small muted">Add a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password and others) to every sign-in. Recommended.</p>
          <div><button type="button" className="btn primary" onClick={start}>Set up two-step verification</button></div>
        </>
      ) : (
        <form onSubmit={enable} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="small">Scan this code with your authenticator app, then enter the 6-digit code it shows.</p>
          <img src={setup.qrDataUrl} alt="QR code for your authenticator app" width={180} height={180} style={{ background: '#fff', borderRadius: 8, padding: 6 }} />
          <p className="xsmall muted">Can't scan? Enter this key: <code style={{ overflowWrap: 'anywhere' }}>{setup.secret}</code></p>
          <div className="field" style={{ maxWidth: 240 }}><label htmlFor="mfa-code">Code</label><input id="mfa-code" className="input code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></div>
          <div className="actions"><button type="submit" className="btn primary" disabled={code.length !== 6}>Turn on</button><button type="button" className="btn" onClick={() => setSetup(null)}>Cancel</button></div>
        </form>
      )}
      {msg && <div className="banner critical" role="alert">{msg}</div>}
    </section>
  );
}

function Password() {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const toast = useToast();
  async function save(e: FormEvent) {
    e.preventDefault(); setErr(null);
    try { await api.post('/auth/password', { currentPassword: cur, newPassword: next }); setCur(''); setNext(''); toast('Password changed. Other sessions were signed out.'); } catch (e2) { setErr(e2); }
  }
  const fieldMsg = err instanceof ApiError ? err.fields.find((f) => f.path === 'newPassword')?.message : undefined;
  return (
    <section className="card" aria-labelledby="pw-h">
      <h2 id="pw-h">Password</h2>
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 360 }}>
        <div className="field"><label htmlFor="pw-cur">Current password</label><input id="pw-cur" type="password" className="input" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></div>
        <div className="field"><label htmlFor="pw-new">New password</label><input id="pw-new" type="password" className="input" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} aria-invalid={Boolean(fieldMsg)} /><span className="hint">At least 12 characters.</span>{fieldMsg && <span className="error">{fieldMsg}</span>}</div>
        <div><button type="submit" className="btn">Change password</button></div>
      </form>
      {!fieldMsg && <ErrorNote error={err} />}
    </section>
  );
}

interface Session { id: string; ip: string | null; userAgent: string | null; createdAt: string; lastSeenAt: string; current: boolean }
function Sessions() {
  const { data, error, reload } = useApi<{ sessions: Session[] }>('/auth/sessions');
  const toast = useToast();
  async function revoke(id: string) { await api.del(`/auth/sessions/${id}`); toast('Signed out that session'); await reload(); }
  return (
    <section className="card" aria-labelledby="sess-h">
      <h2 id="sess-h">Where you're signed in</h2>
      <ErrorNote error={error} />
      {!data ? <Loading /> : (
        <div className="rows">
          {data.sessions.map((s) => (
            <div className="row" key={s.id}>
              <div className="label"><span style={{ fontSize: 14, fontWeight: 600 }}>{browserLabel(s.userAgent)}{s.current ? ' · this browser' : ''}</span><span className="xsmall muted">Last active {ago(s.lastSeenAt)}{s.ip ? ` · ${s.ip}` : ''}</span></div>
              {!s.current && <button type="button" className="btn small" onClick={() => revoke(s.id)}>Sign out</button>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
