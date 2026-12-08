import { Link } from 'react-router-dom';
import type { Device } from '../lib/api';
import { osLabel, ago, pct } from '../lib/format';
import { StateChip } from './StateChip';

export function storageSummary(d: Device) {
  const s = d.health?.storage ?? [];
  const fullest = [...s].sort((a, b) => b.usedBytes / b.totalBytes - a.usedBytes / a.totalBytes)[0];
  return fullest ? { label: fullest.label, percent: pct(fullest.usedBytes, fullest.totalBytes) } : null;
}

export function DeviceCard({ d }: { d: Device }) {
  const st = storageSummary(d);
  const h = d.health;
  const platformLine = [...osLabel(d), d.model].filter(Boolean).join(' · ');
  return (
    <Link to={`/devices/${d.id}`} className={`card card-link${d.state === 'needs_attention' ? ' attention' : ''}`} style={{ gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>{d.name}</span>
          <span className="small muted">{platformLine}</span>
        </div>
        <StateChip state={d.state} />
      </div>
      {h ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
          <div className="metric"><span className="xsmall muted">Battery</span><span className="v num">{h.batteryPercent != null ? `${Math.round(h.batteryPercent)}%` : 'Mains'}</span></div>
          <div className="metric"><span className="xsmall muted">{st?.label ?? 'Storage'}</span><span className="v num" style={st && st.percent >= 90 ? { color: 'var(--attention)' } : undefined}>{st ? `${st.percent}%` : '—'}</span></div>
          <div className="metric"><span className="xsmall muted">Memory free</span><span className="v num">{pct(h.memory.availableBytes, h.memory.totalBytes)}%</span></div>
        </div>
      ) : (
        <p className="small muted">No report yet. Open Kosh on the device to send the first one.</p>
      )}
      <span className="xsmall muted">{d.status === 'paused' ? 'Collection paused' : `Checked in ${ago(d.lastSeenAt)}`}</span>
    </Link>
  );
}
