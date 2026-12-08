import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type AccessEntry, type AppRow, type Device, type Security } from '../lib/api';
import { useApi } from '../lib/useApi';
import {
  osLabel, actionLabel, actorLabel, ago, browserLabel, bytes, CATEGORY_HINT, CATEGORY_LABEL, date, dateTime,
  duration, pct, PERMISSION_LABEL,
} from '../lib/format';
import { StateChip } from '../components/StateChip';
import { Switch } from '../components/Switch';
import { Confirm, ErrorNote, Loading, useToast } from '../components/Feedback';

type Tab = 'health' | 'security' | 'apps' | 'usage' | 'sharing' | 'access';

export function DeviceDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data, error, reload, setData } = useApi<{ device: Device }>(`/devices/${id}`);
  const [tab, setTab] = useState<Tab>('health');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionErr, setActionErr] = useState<unknown>(null);
  const d = data?.device;

  const tabs = useMemo(() => {
    const t: { id: Tab; label: string }[] = [{ id: 'health', label: 'Health' }];
    if (d?.platform === 'windows') t.push({ id: 'security', label: 'Security' });
    t.push({ id: 'apps', label: 'Apps' }, { id: 'usage', label: 'Usage' }, { id: 'sharing', label: 'What it shares' }, { id: 'access', label: 'Who viewed it' });
    return t;
  }, [d?.platform]);

  if (error) return <main className="main"><Link to="/">← All devices</Link><ErrorNote error={error} /></main>;
  if (!d) return <main className="main"><Loading /></main>;

  async function togglePause() {
    setBusy(true); setActionErr(null);
    try {
      await api.post(`/devices/${d!.id}/${d!.status === 'paused' ? 'resume' : 'pause'}`);
      toast(d!.status === 'paused' ? 'Collection resumed' : 'Collection paused');
      await reload();
    } catch (e) { setActionErr(e); } finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true);
    try {
      await api.del(`/devices/${d!.id}`);
      toast(`Removed ${d!.name} and its data`);
      nav('/', { replace: true });
    } catch (e) { setActionErr(e); setConfirmRemove(false); } finally { setBusy(false); }
  }

  const platformLine = [...osLabel(d), d.osBuild, d.manufacturer, d.model].filter(Boolean).join(' · ');
  return (
    <main className="main">
      <Link to="/" className="small" style={{ fontWeight: 500, textDecoration: 'none' }}>← All devices</Link>
      <div className="page-head" style={{ alignItems: 'flex-start' }}>
        <div className="titles">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1>{d.name}</h1>
            <StateChip state={d.state} />
          </div>
          <span className="small muted">{platformLine}{d.agentVersion ? ` · Agent ${d.agentVersion}` : ''} · {d.status === 'paused' ? 'Paused' : `Checked in ${ago(d.lastSeenAt)}`}</span>
        </div>
        <div className="actions">
          <RenameButton device={d} onDone={(name) => setData({ device: { ...d, name } })} />
          <button type="button" className="btn" onClick={togglePause} disabled={busy}>{d.status === 'paused' ? 'Resume collection' : 'Pause collection'}</button>
          <button type="button" className="btn danger" onClick={() => setConfirmRemove(true)}>Remove device</button>
        </div>
      </div>
      <ErrorNote error={actionErr} />
      {d.status === 'paused' && <div className="banner neutral" role="status">Collection is paused. The device keeps running Kosh but sends nothing until you resume.</div>}

      <div className="tabs" role="tablist" aria-label="Device sections">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {tab === 'health' && <HealthPanel d={d} />}
        {tab === 'security' && <SecurityPanel d={d} />}
        {tab === 'apps' && <AppsPanel d={d} />}
        {tab === 'usage' && <UsagePanel d={d} />}
        {tab === 'sharing' && <SharingPanel d={d} onChange={(consents) => setData({ device: { ...d, consents } })} />}
        {tab === 'access' && <AccessPanel d={d} />}
      </div>

      <Confirm open={confirmRemove} title={`Remove ${d.name}?`} confirmLabel="Remove device and data" danger busy={busy}
        onConfirm={remove} onCancel={() => setConfirmRemove(false)}>
        <p>This deletes everything Kosh collected from this device and disconnects its agent at once. You can add it again later with a new code.</p>
      </Confirm>
    </main>
  );
}

function RenameButton({ device, onDone }: { device: Device; onDone: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(device.name);
  const [err, setErr] = useState<unknown>(null);
  const toast = useToast();
  return (
    <>
      <button type="button" className="btn" onClick={() => { setName(device.name); setOpen(true); }}>Rename</button>
      <Confirm open={open} title="Rename device" confirmLabel="Save name" onCancel={() => setOpen(false)}
        onConfirm={async () => {
          try { await api.patch(`/devices/${device.id}`, { name }); onDone(name.trim()); setOpen(false); toast('Name saved'); } catch (e) { setErr(e); }
        }}>
        <div className="field"><label htmlFor="rename">Name</label><input id="rename" className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></div>
        <ErrorNote error={err} />
      </Confirm>
    </>
  );
}

function NoData({ what }: { what: string }) {
  return <div className="empty"><p className="muted">{what}</p></div>;
}

function HealthPanel({ d }: { d: Device }) {
  const h = d.health;
  if (!h) return <NoData what="No report yet. The first one arrives a few minutes after the agent is set up." />;
  const memUsed = h.memory.totalBytes - h.memory.availableBytes;
  return (
    <>
      <div className="grid-3">
        {h.storage.map((s) => {
          const p = pct(s.usedBytes, s.totalBytes);
          return (
            <div className="card" key={s.label}>
              <span className="small muted">{s.label} used</span>
              <span className="num" style={{ fontSize: 24, fontWeight: 600, color: p >= 90 ? 'var(--attention)' : undefined }}>{bytes(s.usedBytes)} of {bytes(s.totalBytes)}</span>
              <div className={`bar${p >= 90 ? ' attention' : ''}`} role="img" aria-label={`${s.label} ${p} percent full`}><span style={{ width: `${p}%` }} /></div>
            </div>
          );
        })}
        <div className="card">
          <span className="small muted">Battery</span>
          <span className="num" style={{ fontSize: 24, fontWeight: 600 }}>{h.batteryPercent != null ? `${Math.round(h.batteryPercent)}%` : 'No battery'}</span>
          <span className="small muted">
            {h.charging ? 'Charging' : h.batteryPercent != null ? 'On battery' : 'Runs on mains power'}
            {h.batteryHealthPercent != null && ` · Health ${Math.round(h.batteryHealthPercent)}%`}
          </span>
        </div>
        <div className="card">
          <span className="small muted">Memory in use</span>
          <span className="num" style={{ fontSize: 24, fontWeight: 600 }}>{bytes(memUsed)} of {bytes(h.memory.totalBytes)}</span>
          <div className="bar" role="img" aria-label={`Memory ${pct(memUsed, h.memory.totalBytes)} percent used`}><span style={{ width: `${pct(memUsed, h.memory.totalBytes)}%` }} /></div>
        </div>
      </div>
      <section className="card" aria-labelledby="sys-h">
        <h2 id="sys-h">System</h2>
        <div className="rows">
          <Row k="Operating system" v={[d.osVersion, d.osBuild].filter(Boolean).join(' ') || '—'} />
          {h.securityPatch && <Row k="Security patch" v={date(h.securityPatch)} />}
          {h.screenLockSet != null && <Row k="Screen lock" v={h.screenLockSet ? 'Set' : 'Not set'} tone={h.screenLockSet ? 'good' : 'attention'} />}
          {h.cpu?.model && <Row k="Processor" v={`${h.cpu.model}${h.cpu.loadPercent != null ? ` · ${Math.round(h.cpu.loadPercent)}% busy` : ''}`} />}
          {h.batteryTempC != null && <Row k="Battery temperature" v={`${h.batteryTempC.toFixed(1)} °C`} />}
          {h.batteryCycleCount != null && <Row k="Battery charge cycles" v={String(h.batteryCycleCount)} />}
          <Row k="Up for" v={duration(h.uptimeSeconds)} />
          {h.networkType && <Row k="Network" v={{ wifi: 'Wi-Fi', cellular: 'Mobile data', ethernet: 'Ethernet', none: 'Offline', other: 'Other' }[h.networkType] ?? h.networkType} />}
          <Row k="Last report" v={dateTime(d.lastCollectedAt)} />
        </div>
      </section>
    </>
  );
}

function Row({ k, v, tone }: { k: string; v: string; tone?: 'good' | 'attention' }) {
  return (
    <div className="row">
      <span style={{ fontSize: 14 }}>{k}</span>
      <span style={{ fontSize: 14, fontWeight: 600, textAlign: 'right', color: tone === 'good' ? 'var(--good)' : tone === 'attention' ? 'var(--attention)' : undefined }}>{v}</span>
    </div>
  );
}

function onOff(v: boolean | null | undefined, onText = 'On', offText = 'Off') {
  return v == null ? { v: 'Unknown' } : { v: v ? onText : offText, tone: (v ? 'good' : 'attention') as 'good' | 'attention' };
}

function SecurityPanel({ d }: { d: Device }) {
  if (!d.consents?.security) return <NoData what="Security status is turned off for this device. Turn it on under What it shares." />;
  const s: Security | null = d.security;
  if (!s) return <NoData what="No security report yet." />;
  const fw = s.firewall ?? {};
  return (
    <section className="card" aria-label="Security">
      <div className="rows">
        <Row k="Microsoft Defender real-time protection" {...onOff(s.realTimeProtection)} />
        {(s.thirdPartyAntivirus ?? []).length > 0 && <Row k="Other antivirus" v={s.thirdPartyAntivirus!.join(', ')} tone="good" />}
        {s.definitionsAgeDays != null && <Row k="Virus definitions" v={s.definitionsAgeDays <= 3 ? 'Up to date' : `${Math.round(s.definitionsAgeDays)} days old`} tone={s.definitionsAgeDays <= 3 ? 'good' : 'attention'} />}
        {s.lastScanAt && <Row k="Last scan" v={dateTime(s.lastScanAt)} />}
        <Row k="Firewall, domain networks" {...onOff(fw.domain)} />
        <Row k="Firewall, private networks" {...onOff(fw.private)} />
        <Row k="Firewall, public networks" {...onOff(fw.public)} />
        <Row k="BitLocker on system drive" {...(s.bitlocker === 'unknown' || !s.bitlocker ? { v: 'Unknown' } : onOff(s.bitlocker === 'on'))} />
        {s.secureBoot != null && <Row k="Secure Boot" {...onOff(s.secureBoot)} />}
        {s.tpmPresent != null && <Row k="TPM security chip" {...onOff(s.tpmPresent, 'Present', 'Not found')} />}
        {s.pendingUpdates != null && <Row k="Windows Update" v={s.pendingUpdates ? `${s.pendingUpdates} pending` : 'Up to date'} tone={s.pendingUpdates ? 'attention' : 'good'} />}
        {s.lastUpdateInstalledAt && <Row k="Last update installed" v={date(s.lastUpdateInstalledAt)} />}
      </div>
    </section>
  );
}

function AppsPanel({ d }: { d: Device }) {
  const { data, error, loading } = useApi<{ apps: AppRow[] }>(d.consents?.apps ? `/devices/${d.id}/apps` : null);
  const [q, setQ] = useState('');
  const [showSystem, setShowSystem] = useState(false);
  if (!d.consents?.apps) return <NoData what="Installed apps are turned off for this device. Turn them on under What it shares." />;
  if (error) return <ErrorNote error={error} />;
  if (loading || !data) return <Loading />;
  const apps = data.apps.filter((a) => (showSystem || !a.isSystem) && (!q || `${a.name} ${a.publisher ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  const systemCount = data.apps.filter((a) => a.isSystem).length;
  return (
    <section className="card" aria-label="Installed apps">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <span className="small muted">{data.apps.length - systemCount} apps{systemCount ? `, ${systemCount} system` : ''}</span>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          {systemCount > 0 && <label className="check small"><input type="checkbox" checked={showSystem} onChange={(e) => setShowSystem(e.target.checked)} />Show system apps</label>}
          <label className="visually-hidden" htmlFor="app-q">Search apps</label>
          <input id="app-q" type="search" className="input" placeholder="Search apps" style={{ width: 220 }} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {apps.length === 0 ? <p className="small muted">{data.apps.length ? 'No apps match.' : 'No apps reported yet.'}</p> : (
        <div className="table-wrap">
          <table style={{ minWidth: 640 }}>
            <thead><tr><th>Name</th><th>Version</th><th>Size</th><th>Use, latest day</th>{d.platform === 'android' ? <th>Sensitive access</th> : <th>Starts at sign-in</th>}<th>Installed</th></tr></thead>
            <tbody>
              {apps.map((a) => (
                <tr key={a.key}>
                  <td><div style={{ fontWeight: 600 }}>{a.name}</div><div className="xsmall muted">{a.publisher ?? a.key}</div></td>
                  <td className="num">{a.version ?? '—'}</td>
                  <td className="num">{bytes(a.sizeBytes)}</td>
                  <td className="num">{d.consents?.usage ? duration(a.usage.latestDaySeconds) : '—'}</td>
                  {d.platform === 'android'
                    ? <td>{a.permissions.length ? a.permissions.map((p) => PERMISSION_LABEL[p] ?? p).join(', ') : <span className="muted">None</span>}</td>
                    : <td>{a.startsAtLogin == null ? '—' : a.startsAtLogin ? 'Yes' : 'No'}</td>}
                  <td className="num">{date(a.installedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function UsagePanel({ d }: { d: Device }) {
  const { data, error } = useApi<{ days: { day: string; seconds: number }[] }>(d.consents?.usage ? `/devices/${d.id}/usage?days=7` : null);
  if (!d.consents?.usage) return <NoData what="App usage time is turned off for this device. Turn it on under What it shares." />;
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;
  if (!data.days.length) return <NoData what="No usage reported in the last 7 days." />;
  const max = Math.max(...data.days.map((x) => x.seconds), 1);
  const total = data.days.reduce((s, x) => s + x.seconds, 0);
  return (
    <section className="card" aria-labelledby="usage-h">
      <h2 id="usage-h">Screen time, last 7 days</h2>
      <p className="small muted">{duration(total)} in total, {duration(Math.round(total / data.days.length))} a day on average.</p>
      <div className="usage-chart" role="img" aria-label={data.days.map((x) => `${date(x.day)}: ${duration(x.seconds)}`).join('; ')}>
        {data.days.map((x) => (
          <div className="col" key={x.day} title={`${date(x.day)}: ${duration(x.seconds)}`}>
            <span className="b" style={{ height: `${(x.seconds / max) * 100}%` }} />
            <span className="d">{new Date(`${x.day}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' })}</span>
          </div>
        ))}
      </div>
      <p className="xsmall muted">Per-app times are in the Apps tab.</p>
    </section>
  );
}

function SharingPanel({ d, onChange }: { d: Device; onChange: (c: NonNullable<Device['consents']>) => void }) {
  const toast = useToast();
  const [err, setErr] = useState<unknown>(null);
  const [pending, setPending] = useState<string | null>(null);
  const consents = d.consents!;
  async function set(category: 'apps' | 'usage' | 'security', enabled: boolean) {
    setErr(null); setPending(category);
    try {
      const r = await api.put<{ consents: NonNullable<Device['consents']> }>(`/devices/${d.id}/consents/${category}`, { enabled });
      onChange(r.consents);
      toast(enabled ? `${CATEGORY_LABEL[category]} turned on` : `${CATEGORY_LABEL[category]} turned off and deleted`);
    } catch (e) { setErr(e); } finally { setPending(null); }
  }
  const cats = (['health', 'apps', 'usage', 'security'] as const).filter((c) => c !== 'security' || d.platform === 'windows');
  return (
    <section className="card" aria-label="What this device shares">
      <p className="small muted">Changes reach the device at its next check-in, within 15 minutes. Turning a category off also deletes what was already collected for it.</p>
      <ErrorNote error={err} />
      <div className="rows">
        {cats.map((c) => (
          <Switch key={c} label={CATEGORY_LABEL[c]} hint={CATEGORY_HINT[c]} checked={consents[c]}
            disabled={c === 'health' || pending === c} onChange={(v) => set(c as 'apps' | 'usage' | 'security', v)} />
        ))}
      </div>
      <p className="small muted">Kosh never reads messages, notifications, your screen, keystrokes, calls or location.</p>
    </section>
  );
}

function AccessPanel({ d }: { d: Device }) {
  const { data, error } = useApi<{ entries: AccessEntry[] }>(`/devices/${d.id}/access-log`);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Loading />;
  return (
    <section className="card" aria-label="Who viewed this device">
      <p className="small muted">No one else has access to this device. Every view is recorded here. <Link to="/privacy">Full access log</Link></p>
      <div className="rows">
        {data.entries.map((e, i) => (
          <div className="row" key={i}>
            <div className="label"><span style={{ fontSize: 14 }}>{actorLabel(e.actorType)} · {actionLabel(e.action)}</span><span className="xsmall muted">{browserLabel(e.userAgent)}</span></div>
            <span className="small muted num" style={{ whiteSpace: 'nowrap' }}>{dateTime(e.at)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
