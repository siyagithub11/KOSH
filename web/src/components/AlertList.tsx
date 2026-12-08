import type { Alert } from '../lib/api';
import { ago } from '../lib/format';
import { Clock, Info, Warn } from './Icons';

export function AlertList({ alerts, onDismiss }: { alerts: Alert[]; onDismiss?: (a: Alert) => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {alerts.map((a) => (
        <div key={a.id} className={`alert-item ${a.severity}`}>
          {a.severity === 'info' ? (a.kind === 'device_offline' ? <Clock /> : <Info />) : <Warn style={{ color: a.severity === 'critical' ? 'var(--critical)' : 'var(--attention)' }} />}
          <div className="text">
            <span style={{ fontSize: 14, fontWeight: 600 }}>
              <span className="visually-hidden">{a.severity === 'critical' ? 'Critical: ' : a.severity === 'warning' ? 'Warning: ' : 'Note: '}</span>
              {a.title}
            </span>
            <span className="small muted">{a.body}</span>
            <span className="xsmall muted">{a.resolvedAt ? `Closed ${ago(a.resolvedAt)}` : `Raised ${ago(a.createdAt)}`}</span>
          </div>
          {onDismiss && !a.resolvedAt && (
            <button type="button" className="btn small" onClick={() => onDismiss(a)} aria-label={`Dismiss: ${a.title}`}>Dismiss</button>
          )}
        </div>
      ))}
    </div>
  );
}
