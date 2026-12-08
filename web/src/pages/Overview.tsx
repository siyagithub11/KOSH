import { Link } from 'react-router-dom';
import type { Alert, Device, Integration } from '../lib/api';
import { useApi } from '../lib/useApi';
import { DeviceCard } from '../components/DeviceCard';
import { AlertList } from '../components/AlertList';
import { ErrorNote, Loading } from '../components/Feedback';
import { Eye } from '../components/Icons';
import { ago } from '../lib/format';

interface OverviewData { devices: Device[]; alerts: Alert[]; integrations: Integration[] }

export function Overview() {
  const { data, error, loading } = useApi<OverviewData>('/overview');
  const latest = data?.devices.map((d) => d.lastSeenAt).filter(Boolean).sort().pop() ?? null;
  return (
    <main className="main">
      <div className="page-head">
        <div className="titles">
          <h1>Your devices</h1>
          {data && data.devices.length > 0 && <span className="small muted">Latest check-in {ago(latest)}</span>}
        </div>
        <Link to="/devices/add" className="btn primary">Add device</Link>
      </div>
      <div className="banner"><Eye /><span>Only you can see this data. Nothing is shared. <Link to="/privacy">Review access</Link></span></div>
      <ErrorNote error={error} />
      {loading && !data && <Loading />}
      {data && data.devices.length === 0 && (
        <div className="empty">
          <h2>Add your first device</h2>
          <p className="muted">Install the Kosh agent on an Android phone or Windows PC, then enter the code from this dashboard. You choose what it shares.</p>
          <Link to="/devices/add" className="btn primary">Add device</Link>
        </div>
      )}
      {data && data.devices.length > 0 && (
        <div className="grid-cards">{data.devices.map((d) => <DeviceCard key={d.id} d={d} />)}</div>
      )}
      {data && (
        <div className="grid-2">
          <section className="card" aria-labelledby="alerts-h">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
              <h2 id="alerts-h">Alerts</h2>
              <Link to="/alerts" className="small" style={{ fontWeight: 600 }}>All alerts</Link>
            </div>
            {data.alerts.length ? <AlertList alerts={data.alerts.slice(0, 4)} /> : <p className="small muted">Nothing needs your attention.</p>}
          </section>
          <section className="card" aria-labelledby="acc-h">
            <h2 id="acc-h">Connected accounts</h2>
            <div className="rows">
              {data.integrations.map((i) => (
                <div className="row" key={i.id}>
                  <div className="label"><span style={{ fontWeight: 600, fontSize: 14 }}>Instagram · @{i.username}</span><span className="small muted">Professional account</span></div>
                  <span className="small" style={{ color: 'var(--good)', fontWeight: 600 }}>Connected</span>
                </div>
              ))}
              {!data.integrations.length && (
                <div className="row">
                  <div className="label"><span style={{ fontWeight: 600, fontSize: 14 }}>Instagram professional account</span><span className="small muted">Posts and engagement</span></div>
                  <Link to="/accounts" className="small" style={{ fontWeight: 600 }}>Connect</Link>
                </div>
              )}
              <div className="row">
                <div className="label"><span style={{ fontWeight: 600, fontSize: 14 }}>WhatsApp, Snapchat, personal Instagram</span><span className="small muted">These apps offer no official way to connect personal accounts.</span></div>
                <Link to="/accounts" className="small" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>Why</Link>
              </div>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
