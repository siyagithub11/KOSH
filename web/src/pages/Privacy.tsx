import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, type AccessEntry } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useAuth } from '../lib/auth';
import { actionLabel, actorLabel, browserLabel, CATEGORY_LABEL, dateTime } from '../lib/format';
import { Confirm, ErrorNote, Loading } from '../components/Feedback';
import { Lock } from '../components/Icons';

interface Summary {
  devices: { id: string; name: string; platform: string; consents: Record<string, { enabled: boolean; updatedAt: string }> }[];
  retention: { telemetryDays: number; usageMonths: number };
  storageRegion: string;
  neverCollected: string[];
}

export function Privacy() {
  const { data: summary, error } = useApi<Summary>('/privacy/summary');
  return (
    <main className="main narrow">
      <div className="titles"><h1>Privacy center</h1><p className="muted">What Kosh collects, who can see it, and how to take it back.</p></div>
      <ErrorNote error={error} />
      {!summary ? <Loading /> : (
        <>
          <section className="card" aria-labelledby="collect-h">
            <h2 id="collect-h">What each device shares</h2>
            {summary.devices.length === 0 ? <p className="small muted">No devices yet, so Kosh holds no device data.</p> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Device</th>{['health', 'apps', 'usage', 'security'].map((c) => <th key={c}>{CATEGORY_LABEL[c]}</th>)}</tr></thead>
                  <tbody>
                    {summary.devices.map((d) => (
                      <tr key={d.id}>
                        <td><Link to={`/devices/${d.id}`} style={{ fontWeight: 600 }}>{d.name}</Link></td>
                        {['health', 'apps', 'usage', 'security'].map((c) => {
                          const v = d.consents[c];
                          const na = c === 'security' && d.platform !== 'windows';
                          return <td key={c}>{na ? <span className="muted">Not on Android</span> : v?.enabled ? <span style={{ color: 'var(--good)', fontWeight: 600 }}>On</span> : <span className="muted">Off</span>}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="small muted">Change these on each device's page, under What it shares. Kosh never collects {summary.neverCollected.join(', ')}.</p>
          </section>
          <div className="grid-2">
            <section className="card" aria-labelledby="who-h">
              <h2 id="who-h">Who can see your data</h2>
              <div className="banner"><Lock /><span style={{ fontWeight: 600 }}>Only you</span></div>
              <p className="small muted">Personal accounts cannot share device data with other adults. That keeps Kosh from being used to watch someone else.</p>
            </section>
            <YourData summary={summary} />
          </div>
        </>
      )}
      <AccessLog />
    </main>
  );
}

function YourData({ summary }: { summary: Summary }) {
  const [confirm, setConfirm] = useState(false);
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const { refresh } = useAuth();
  const nav = useNavigate();
  async function del() {
    setBusy(true); setErr(null);
    try { await api.del('/account', { password, confirm: typed }); await refresh(); nav('/signin', { replace: true }); } catch (e) { setErr(e); } finally { setBusy(false); }
  }
  return (
    <section className="card" aria-labelledby="yours-h">
      <h2 id="yours-h">Your data</h2>
      <p className="small muted">Device reports are kept {summary.retention.telemetryDays} days and usage history {summary.retention.usageMonths} months, then deleted. Stored in {summary.storageRegion}.</p>
      <div className="actions">
        <a className="btn" href="/api/v1/privacy/export" download>Export everything</a>
        <button type="button" className="btn danger" onClick={() => setConfirm(true)}>Delete account and data</button>
      </div>
      <Confirm open={confirm} title="Delete your account?" confirmLabel="Delete everything" danger busy={busy || typed !== 'DELETE' || !password}
        onConfirm={del} onCancel={() => { setConfirm(false); setErr(null); }}>
        <p>This deletes your account, every device, all collected data, connected accounts and the access log. Your devices stop reporting at once. This cannot be undone.</p>
        <div className="field"><label htmlFor="del-pw">Password</label><input id="del-pw" type="password" className="input" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        <div className="field"><label htmlFor="del-type">Type DELETE to confirm</label><input id="del-type" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} /></div>
        <ErrorNote error={err} />
      </Confirm>
    </section>
  );
}

function AccessLog() {
  const [pages, setPages] = useState<AccessEntry[][]>([]);
  const [next, setNext] = useState<number | null>(null);
  const first = useApi<{ entries: AccessEntry[]; nextBefore: number | null }>('/privacy/access-log?limit=25');
  const [busy, setBusy] = useState(false);
  const entries = [...(first.data?.entries ?? []), ...pages.flat()];
  const cursor = pages.length ? next : first.data?.nextBefore ?? null;
  async function more() {
    if (!cursor) return;
    setBusy(true);
    try {
      const r = await api.get<{ entries: AccessEntry[]; nextBefore: number | null }>(`/privacy/access-log?limit=25&before=${cursor}`);
      setPages([...pages, r.entries]); setNext(r.nextBefore);
    } finally { setBusy(false); }
  }
  return (
    <section className="card" aria-labelledby="log-h">
      <h2 id="log-h">Access log</h2>
      <p className="small muted">Every time anyone or anything reads your data, it is recorded here. Entries cannot be edited.</p>
      <ErrorNote error={first.error} />
      {!first.data ? <Loading /> : (
        <div className="table-wrap">
          <table style={{ minWidth: 560 }}>
            <thead><tr><th>When</th><th>Who</th><th>What</th><th>From</th></tr></thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="num muted" style={{ whiteSpace: 'nowrap' }}>{dateTime(e.at)}</td>
                  <td>{actorLabel(e.actorType)}</td>
                  <td>{actionLabel(e.action)}{e.targetName ? `: ${e.targetName}` : ''}</td>
                  <td className="muted">{browserLabel(e.userAgent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cursor && <div><button type="button" className="btn small" onClick={more} disabled={busy}>Show older entries</button></div>}
    </section>
  );
}
