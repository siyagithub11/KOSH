import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { Logo } from './Icons';

const ic = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
const NAV = [
  { to: '/', label: 'Overview', short: 'Devices', end: true, icon: <svg {...ic}><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8" /></svg> },
  { to: '/alerts', label: 'Alerts', short: 'Alerts', icon: <svg {...ic}><path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 004 0" /></svg> },
  { to: '/accounts', label: 'Accounts', short: 'Accounts', icon: <svg {...ic}><circle cx="12" cy="8" r="3.5" /><path d="M5 20c1.2-4 4-5.5 7-5.5s5.8 1.5 7 5.5" /></svg> },
  { to: '/privacy', label: 'Privacy center', short: 'Privacy', icon: <svg {...ic}><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" /></svg> },
  { to: '/settings', label: 'Settings', short: 'Settings', icon: <svg {...ic}><circle cx="12" cy="12" r="3" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" /></svg> },
];

export function Layout() {
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  return (
    <div className="shell">
      <aside className="sidebar">
        <NavLink to="/" className="brand" aria-label="Kosh home"><Logo /><span>Kosh</span></NavLink>
        <nav aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className="navlink" aria-label={n.label}>{n.icon}<span className="nav-long">{n.label}</span><span className="nav-short" aria-hidden="true">{n.short}</span></NavLink>
          ))}
        </nav>
        <div className="account-box">
          <span className="small" style={{ fontWeight: 600 }}>{user?.displayName}</span>
          <span className="xsmall muted" style={{ overflowWrap: 'anywhere' }}>{user?.email}</span>
          <button type="button" className="btn small" onClick={async () => { await signOut(); nav('/signin'); }}>Sign out</button>
        </div>
      </aside>
      <Outlet />
    </div>
  );
}
