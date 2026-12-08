import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, type Integration } from '../lib/api';
import { useApi } from '../lib/useApi';
import { date } from '../lib/format';
import { Confirm, ErrorNote, Loading, useToast } from '../components/Feedback';

interface Media { id: string; caption: string | null; mediaType: string; permalink: string | null; timestamp: string; likeCount: number | null; commentsCount: number | null }

const RESULT: Record<string, { tone: string; text: string }> = {
  connected: { tone: '', text: 'Instagram account connected.' },
  cancelled: { tone: 'neutral', text: 'Connection cancelled. Nothing was shared.' },
  expired: { tone: 'attention', text: 'That sign-in link expired. Start again.' },
  failed: { tone: 'critical', text: 'Instagram did not accept the connection. Try again in a few minutes.' },
  not_professional: { tone: 'attention', text: 'That is a personal Instagram account. Only Business and Creator accounts can be connected. Switch it to a professional account in the Instagram app, then try again.' },
};

export function Accounts() {
  const [params, setParams] = useSearchParams();
  const result = params.get('instagram');
  const { data, error, reload } = useApi<{ available: { instagram: boolean }; integrations: Integration[] }>('/integrations');
  const [err, setErr] = useState<unknown>(null);
  const [disconnect, setDisconnect] = useState<Integration | null>(null);
  const toast = useToast();
  useEffect(() => { if (result === 'connected') void reload(); }, [result, reload]);

  async function connect() {
    setErr(null);
    try { const r = await api.post<{ url: string }>('/integrations/instagram/start'); window.location.assign(r.url); } catch (e) { setErr(e); }
  }
  async function doDisconnect() {
    if (!disconnect) return;
    try { await api.del(`/integrations/${disconnect.id}`); toast('Instagram disconnected'); setDisconnect(null); await reload(); } catch (e) { setErr(e); }
  }

  return (
    <main className="main narrow">
      <div className="titles"><h1>Accounts</h1><p className="muted">Connect accounts through each company's official sign-in. Kosh only gets what that company's API allows.</p></div>
      {result && RESULT[result] && (
        <div className={`banner ${RESULT[result].tone}`} role="status">
          <span style={{ flex: 1 }}>{RESULT[result].text}</span>
          <button type="button" className="btn small" onClick={() => setParams({})}>Close</button>
        </div>
      )}
      <ErrorNote error={error ?? err} />
      {!data ? <Loading /> : (
        <section className="card" aria-labelledby="ig-h">
          <h2 id="ig-h">Instagram professional accounts</h2>
          <p className="small muted">Business and Creator accounts: profile, recent posts, likes and comment counts. Personal accounts cannot connect; Instagram closed that API in December 2024.</p>
          {data.integrations.length > 0 && (
            <div className="rows">
              {data.integrations.map((i) => <InstagramRow key={i.id} i={i} onDisconnect={() => setDisconnect(i)} />)}
            </div>
          )}
          {data.available.instagram ? (
            <div><button type="button" className="btn primary" onClick={connect}>{data.integrations.length ? 'Connect another account' : 'Connect Instagram'}</button></div>
          ) : (
            <div className="banner neutral" role="note">Instagram connection is not set up on this Kosh server yet. The administrator needs to add Meta app credentials and pass Meta's App Review.</div>
          )}
        </section>
      )}
      <section className="card" aria-labelledby="none-h">
        <h2 id="none-h">Apps with no official connection</h2>
        <div className="rows">
          <div className="row"><div className="label"><span style={{ fontWeight: 600 }}>WhatsApp</span><span className="small muted">No API for personal accounts. WhatsApp Business numbers can connect through Meta's Cloud API in a later version.</span></div></div>
          <div className="row"><div className="label"><span style={{ fontWeight: 600 }}>Snapchat</span><span className="small muted">Snapchat's API only shares a display name and avatar. Chats and snaps are never available.</span></div></div>
          <div className="row"><div className="label"><span style={{ fontWeight: 600 }}>Facebook profile and Messenger</span><span className="small muted">Personal profiles and chats are not available. Facebook Page analytics is planned.</span></div></div>
        </div>
        <p className="small muted">Each of these apps lets you download your own data from its settings. Importing those downloads into Kosh is planned for a later version.</p>
      </section>
      <Confirm open={Boolean(disconnect)} title="Disconnect Instagram?" confirmLabel="Disconnect" danger onConfirm={doDisconnect} onCancel={() => setDisconnect(null)}>
        <p>Kosh deletes its access token for @{disconnect?.username}. You can also remove Kosh in Instagram under Settings, Apps and websites.</p>
      </Confirm>
    </main>
  );
}

function InstagramRow({ i, onDisconnect }: { i: Integration; onDisconnect: () => void }) {
  const [open, setOpen] = useState(false);
  const { data, error, loading } = useApi<{ media: Media[] }>(open ? `/integrations/${i.id}/instagram/media` : null);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '12px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div className="label"><span style={{ fontWeight: 600 }}>@{i.username}</span><span className="small muted">{i.accountType === 'BUSINESS' ? 'Business' : 'Creator'} account · connected {date(i.connectedAt)}</span></div>
        <div className="actions">
          <button type="button" className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide posts' : 'Show recent posts'}</button>
          <button type="button" className="btn small danger" onClick={onDisconnect}>Disconnect</button>
        </div>
      </div>
      {open && (error ? <ErrorNote error={error} /> : loading || !data ? <Loading /> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Post</th><th>Type</th><th>Likes</th><th>Comments</th><th>Posted</th></tr></thead>
            <tbody>
              {data.media.map((m) => (
                <tr key={m.id}>
                  <td>{m.permalink ? <a href={m.permalink} target="_blank" rel="noreferrer">{m.caption?.slice(0, 60) || 'Untitled post'}</a> : (m.caption?.slice(0, 60) || 'Untitled post')}</td>
                  <td>{m.mediaType.replace('_', ' ').toLowerCase()}</td>
                  <td className="num">{m.likeCount ?? '—'}</td>
                  <td className="num">{m.commentsCount ?? '—'}</td>
                  <td className="num">{date(m.timestamp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
