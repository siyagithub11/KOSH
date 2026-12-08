export function bytes(n: number | null | undefined): string {
  if (n == null) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n; let i = 0;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i++; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export function pct(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

export function duration(seconds: number | null | undefined): string {
  if (!seconds) return '0m';
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const s = Math.round((Date.parse(iso) - now) / 1000);
  const abs = Math.abs(s);
  if (abs < 60) return 'just now';
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  return rtf.format(Math.round(s / 86400), 'day');
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

export function date(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(iso));
}

/** Plain-language descriptions of access-log actions. */
const ACTIONS: Record<string, string> = {
  'account.created': 'Created the account',
  'auth.login': 'Signed in',
  'auth.password_ok': 'Entered password (waiting for code)',
  'auth.login_failed': 'Failed sign-in attempt',
  'auth.mfa_failed': 'Wrong two-step code',
  'auth.mfa_enabled': 'Turned on two-step verification',
  'auth.mfa_disabled': 'Turned off two-step verification',
  'auth.password_changed': 'Changed password',
  'auth.session_revoked': 'Signed out a session',
  'overview.viewed': 'Viewed the overview',
  'devices.listed': 'Viewed the device list',
  'device.viewed': 'Viewed device',
  'device.apps_viewed': 'Viewed installed apps',
  'device.usage_viewed': 'Viewed app usage',
  'device.enrolled': 'Device added',
  'device.unenrolled': 'Device removed itself',
  'device.removed': 'Removed device',
  'device.renamed': 'Renamed device',
  'device.paused': 'Paused collection',
  'device.resumed': 'Resumed collection',
  'enrollment.code_created': 'Created an enrollment code',
  'privacy.exported': 'Exported all data',
  'integration.instagram.connected': 'Connected Instagram',
  'integration.instagram.disconnected': 'Disconnected Instagram',
  'integration.instagram.media_viewed': 'Viewed Instagram posts',
};
export function actionLabel(action: string): string {
  const consent = action.match(/^consent\.(\w+)\.(granted|withdrawn)$/);
  if (consent) return `${consent[2] === 'granted' ? 'Allowed' : 'Stopped'} ${CATEGORY_LABEL[consent[1]]?.toLowerCase() ?? consent[1]}`;
  return ACTIONS[action] ?? action;
}

export function actorLabel(type: string): string {
  return type === 'user' ? 'You' : type === 'device' ? 'Device agent' : 'Kosh system';
}

export function browserLabel(ua: string | null): string {
  if (!ua) return '—';
  const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /okhttp|Kosh-Android/i.test(ua) ? 'Android agent' : /Kosh-Windows/i.test(ua) ? 'Windows agent' : 'Other client';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : /iPhone|iPad/.test(ua) ? 'iOS' : '';
  return os && !b.includes('agent') ? `${b} on ${os}` : b;
}

export const CATEGORY_LABEL: Record<string, string> = {
  health: 'Device health', apps: 'Installed apps', usage: 'App usage time', security: 'Security status',
};
export const CATEGORY_HINT: Record<string, string> = {
  health: 'Battery, storage, memory, OS version. Needed for the dashboard to work.',
  apps: 'Names, versions and sizes. On Android, which apps hold camera, microphone or location access. Never app contents.',
  usage: 'Minutes per app per day. On Android this needs Usage Access.',
  security: 'Antivirus, firewall, disk encryption and pending updates (Windows).',
};
export const PERMISSION_LABEL: Record<string, string> = {
  camera: 'Camera', microphone: 'Microphone', location: 'Location', contacts: 'Contacts', sms: 'SMS',
  call_log: 'Call log', phone: 'Phone', storage: 'Files', body_sensors: 'Body sensors',
};

/** "Windows 11 Pro", or "Android · 14" when the OS string does not name the platform. */
export function osLabel(d: { platform: 'android' | 'windows'; osVersion: string | null }): string[] {
  const name = d.platform === 'android' ? 'Android' : 'Windows';
  if (!d.osVersion) return [name];
  return d.osVersion.toLowerCase().includes(name.toLowerCase()) ? [d.osVersion] : [name, d.osVersion];
}
