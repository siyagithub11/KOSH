import type { DeviceState } from '../lib/api';
import { Check, Dot, Pause, Warn, Clock } from './Icons';

const MAP: Record<DeviceState, { cls: string; label: string; icon: JSX.Element }> = {
  healthy: { cls: 'healthy', label: 'Healthy', icon: <Check /> },
  needs_attention: { cls: 'attention', label: 'Needs attention', icon: <Warn width={14} height={14} /> },
  offline: { cls: 'neutral', label: 'Offline', icon: <Dot /> },
  paused: { cls: 'neutral', label: 'Paused', icon: <Pause /> },
  waiting: { cls: 'info', label: 'Waiting for first report', icon: <Clock width={14} height={14} /> },
};

export function StateChip({ state }: { state: DeviceState }) {
  const m = MAP[state];
  return <span className={`chip ${m.cls}`}>{m.icon}{m.label}</span>;
}
