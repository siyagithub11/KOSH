import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Logo } from '../components/Icons';

function fieldError(err: unknown, path: string): string | undefined {
  return err instanceof ApiError ? err.fields.find((f) => f.path === path)?.message : undefined;
}
function formError(err: unknown): string | null {
  if (!err) return null;
  if (err instanceof ApiError) return err.fields.length ? null : err.message;
  return 'Could not reach Kosh. Check your connection and try again.';
}

function Shell({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <main className="auth-wrap">
      <div className="auth-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Logo /><span style={{ font: '600 20px var(--font-heading)' }}>Kosh</span></div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h1 style={{ fontSize: 26 }}>{title}</h1>
          {sub && <p className="muted">{sub}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}

export function SignIn() {
  const nav = useNavigate();
  const loc = useLocation();
  const { refresh } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const next = (loc.state as { from?: string } | null)?.from ?? '/';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await api.post<{ mfaRequired: boolean }>('/auth/login', { email, password });
      await refresh();
      nav(r.mfaRequired ? '/verify' : next, { replace: true, state: { from: next } });
    } catch (e2) { setErr(e2); } finally { setBusy(false); }
  }

  return (
    <Shell title="Sign in" sub="See your devices and who has accessed their data.">
      <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {formError(err) && <div className="banner critical" role="alert">{formError(err)}</div>}
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input id="password" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p className="small muted">New to Kosh? <Link to="/signup">Create an account</Link></p>
    </Shell>
  );
}

export function SignUp() {
  const nav = useNavigate();
  const { refresh } = useAuth();
  const [form, setForm] = useState({ displayName: '', email: '', password: '', acceptPrivacyNotice: false });
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      await api.post('/auth/signup', form);
      await refresh();
      nav('/devices/add', { replace: true });
    } catch (e2) { setErr(e2); } finally { setBusy(false); }
  }

  const fe = (p: string) => fieldError(err, p);
  return (
    <Shell title="Create your account" sub="Only you will see the data from your devices.">
      <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {formError(err) && <div className="banner critical" role="alert">{formError(err)}</div>}
        <div className="field">
          <label htmlFor="name">Your name</label>
          <input id="name" className="input" autoComplete="name" value={form.displayName} onChange={set('displayName')} aria-invalid={Boolean(fe('displayName'))} />
          {fe('displayName') && <span className="error">{fe('displayName')}</span>}
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" className="input" type="email" autoComplete="email" value={form.email} onChange={set('email')} aria-invalid={Boolean(fe('email'))} />
          {fe('email') && <span className="error">{fe('email')}</span>}
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input id="password" className="input" type="password" autoComplete="new-password" value={form.password} onChange={set('password')} aria-invalid={Boolean(fe('password'))} aria-describedby="pw-hint" />
          <span className="hint" id="pw-hint">At least 12 characters. A short phrase works well.</span>
          {fe('password') && <span className="error">{fe('password')}</span>}
        </div>
        <label className="check">
          <input type="checkbox" checked={form.acceptPrivacyNotice} onChange={set('acceptPrivacyNotice')} />
          <span>I have read the <a href="/privacy-notice" target="_blank" rel="noreferrer">privacy notice</a>. Kosh collects device health, app lists and usage only from devices I add, and never reads messages or screens.</span>
        </label>
        {fe('acceptPrivacyNotice') && <span className="error small">{fe('acceptPrivacyNotice')}</span>}
        <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
      </form>
      <p className="small muted">Already have an account? <Link to="/signin">Sign in</Link></p>
    </Shell>
  );
}

export function VerifyMfa() {
  const nav = useNavigate();
  const loc = useLocation();
  const { refresh, signOut } = useAuth();
  const [code, setCode] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const next = (loc.state as { from?: string } | null)?.from ?? '/';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      await api.post('/auth/mfa/verify', { code });
      await refresh();
      nav(next, { replace: true });
    } catch (e2) { setErr(e2); } finally { setBusy(false); }
  }
  return (
    <Shell title="Enter your code" sub="Open your authenticator app and enter the 6-digit code for Kosh.">
      <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {err != null && <div className="banner critical" role="alert">{err instanceof ApiError ? (err.fields[0]?.message ?? err.message) : 'Could not verify. Try again.'}</div>}
        <div className="field">
          <label htmlFor="code">Authentication code</label>
          <input id="code" className="input code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        </div>
        <button type="submit" className="btn primary" disabled={busy || code.length !== 6}>Verify</button>
      </form>
      <button type="button" className="btn link" onClick={async () => { await signOut(); nav('/signin'); }}>Use a different account</button>
    </Shell>
  );
}
