import { useState } from 'react';
import { api, type Alert } from '../lib/api';
import { useApi } from '../lib/useApi';
import { AlertList } from '../components/AlertList';
import { ErrorNote, Loading, useToast } from '../components/Feedback';

export function Alerts() {
  const [status, setStatus] = useState<'open' | 'resolved'>('open');
  const { data, error, reload } = useApi<{ alerts: Alert[] }>(`/alerts?status=${status}`);
  const [err, setErr] = useState<unknown>(null);
  const toast = useToast();
  async function dismiss(a: Alert) {
    try { await api.post(`/alerts/${a.id}/dismiss`); toast('Alert dismissed'); await reload(); } catch (e) { setErr(e); }
  }
  return (
    <main className="main narrow">
      <div className="titles"><h1>Alerts</h1><p className="muted">Kosh checks each report for low storage, weak batteries, missing protection and devices that stop checking in.</p></div>
      <div className="tabs" role="tablist" aria-label="Alert status">
        <button type="button" role="tab" aria-selected={status === 'open'} onClick={() => setStatus('open')}>Open</button>
        <button type="button" role="tab" aria-selected={status === 'resolved'} onClick={() => setStatus('resolved')}>Closed</button>
      </div>
      <ErrorNote error={error ?? err} />
      {!data ? <Loading /> : data.alerts.length === 0 ? (
        <div className="empty"><p className="muted">{status === 'open' ? 'Nothing needs your attention.' : 'No closed alerts yet.'}</p></div>
      ) : (
        <section className="card" aria-label={`${status} alerts`}>
          <AlertList alerts={data.alerts.map((a) => ({ ...a, title: a.title }))} onDismiss={status === 'open' ? dismiss : undefined} />
          {status === 'open' && <p className="xsmall muted">A dismissed alert comes back on the next report if the problem is still there.</p>}
        </section>
      )}
    </main>
  );
}
