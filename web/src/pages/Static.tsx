import { Link } from 'react-router-dom';
import { Logo } from '../components/Icons';
import { useApi } from '../lib/useApi';

export function PrivacyNotice() {
  const { data } = useApi<{ dataRegion: string; retention: { telemetryDays: number; usageMonths: number }; grievanceOfficer: { name: string; email: string } | null }>('/meta');
  return (
    <main className="main narrow" style={{ margin: '0 auto' }}>
      <Link to="/" className="brand" style={{ padding: 0 }}><Logo /><span>Kosh</span></Link>
      <h1>Privacy notice</h1>
      <p className="small muted">Draft for legal review. Not yet approved for launch.</p>
      <section className="card">
        <h2>What we collect, and only from devices you add</h2>
        <p>Device health (battery, storage, memory, operating system), and if you allow it: the list of installed apps, minutes of use per app per day, and on Windows the security status. On Android we note which apps hold camera, microphone, location, contacts or SMS access.</p>
        <h2>What we never collect</h2>
        <p>Messages, notification contents, screen contents, keystrokes, calls, browsing history, contacts, photos, files, precise location, or anything stored inside another app.</p>
        <h2>Who can see it</h2>
        <p>Only you. Personal accounts cannot share device data with other people. Every access is recorded in your access log.</p>
        <h2>How long we keep it</h2>
        <p>Device reports for {data?.retention.telemetryDays ?? 90} days and usage history for {data?.retention.usageMonths ?? 13} months, then they are deleted automatically.{data ? ` Data is stored in ${data.dataRegion}.` : ''}</p>
        <h2>Your rights</h2>
        <p>You can turn any optional category off at any time, which also deletes what was collected under it. You can export everything as a file, and delete your account and all data from the Privacy center.</p>
        <h2>Contact</h2>
        <p>For questions or complaints about your data, contact our grievance officer
          {data?.grievanceOfficer
            ? <>: {data.grievanceOfficer.name}, <a href={`mailto:${data.grievanceOfficer.email}`}>{data.grievanceOfficer.email}</a>.</>
            : ' (contact details not configured on this server).'}</p>
      </section>
    </main>
  );
}

export function NotFound() {
  return (
    <main className="main narrow">
      <h1>Page not found</h1>
      <p className="muted">That address does not match any page in Kosh.</p>
      <div><Link to="/" className="btn primary">Go to your devices</Link></div>
    </main>
  );
}
