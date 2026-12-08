import type { Health, Security } from './schemas.js';

export interface AlertCandidate {
  kind: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  body: string;
}

/** Kinds owned by the telemetry rules; open alerts of these kinds resolve when the condition clears. */
export const RULE_KINDS = [
  'storage_high', 'battery_health_low', 'antivirus_off', 'firewall_off',
  'bitlocker_off', 'updates_pending', 'patch_old', 'screen_lock_off',
] as const;

export const STORAGE_HIGH_RATIO = 0.9;
export const BATTERY_HEALTH_MIN = 80;
export const PATCH_MAX_AGE_DAYS = 90;

function pctString(r: number) {
  return `${Math.round(r * 100)}%`;
}

export function evaluateRules(
  deviceName: string,
  platform: 'android' | 'windows',
  health: Health,
  security: Security | null | undefined,
  now: Date = new Date(),
): AlertCandidate[] {
  const out: AlertCandidate[] = [];

  const fullest = health.storage
    .filter((s) => s.totalBytes > 0)
    .map((s) => ({ ...s, ratio: s.usedBytes / s.totalBytes }))
    .sort((a, b) => b.ratio - a.ratio)[0];
  if (fullest && fullest.ratio >= STORAGE_HIGH_RATIO) {
    const freeGb = Math.max(0, (fullest.totalBytes - fullest.usedBytes) / 1e9);
    out.push({
      kind: 'storage_high',
      severity: fullest.ratio >= 0.97 ? 'critical' : 'warning',
      title: `${deviceName} ${fullest.label} is ${pctString(fullest.ratio)} full`,
      body: `${freeGb.toFixed(1)} GB free. Low space can stop updates and slow the device.`,
    });
  }

  if (health.batteryHealthPercent != null && health.batteryHealthPercent < BATTERY_HEALTH_MIN) {
    out.push({
      kind: 'battery_health_low',
      severity: 'warning',
      title: `${deviceName} battery health is ${Math.round(health.batteryHealthPercent)}%`,
      body: 'The battery holds noticeably less charge than when new. Consider a replacement.',
    });
  }

  if (platform === 'android') {
    if (health.screenLockSet === false) {
      out.push({
        kind: 'screen_lock_off',
        severity: 'warning',
        title: `${deviceName} has no screen lock`,
        body: 'Anyone who picks up the phone can open it. Set a PIN, pattern or password.',
      });
    }
    if (health.securityPatch) {
      const ageDays = (now.getTime() - Date.parse(`${health.securityPatch}T00:00:00Z`)) / 86_400_000;
      if (ageDays > PATCH_MAX_AGE_DAYS) {
        out.push({
          kind: 'patch_old',
          severity: 'warning',
          title: `${deviceName} security patch is ${Math.floor(ageDays)} days old`,
          body: `Installed patch level ${health.securityPatch}. Check Settings for a system update.`,
        });
      }
    }
  }

  if (platform === 'windows' && security) {
    const thirdParty = (security.thirdPartyAntivirus ?? []).length > 0;
    if (security.realTimeProtection === false && !thirdParty) {
      out.push({
        kind: 'antivirus_off',
        severity: 'critical',
        title: `${deviceName} has no active antivirus`,
        body: 'Microsoft Defender real-time protection is off and no other antivirus was found.',
      });
    }
    const fw = security.firewall ?? {};
    const off = (['domain', 'private', 'public'] as const).filter((p) => fw[p] === false);
    if (off.length) {
      out.push({
        kind: 'firewall_off',
        severity: 'warning',
        title: `${deviceName} firewall is off for ${off.join(', ')} networks`,
        body: 'Turn the firewall back on in Windows Security.',
      });
    }
    if (security.bitlocker === 'off') {
      out.push({
        kind: 'bitlocker_off',
        severity: 'warning',
        title: `${deviceName} disk is not encrypted`,
        body: 'If this laptop is lost, its files can be read. Turn on BitLocker or Device Encryption.',
      });
    }
    if (security.pendingUpdates && security.pendingUpdates > 0) {
      out.push({
        kind: 'updates_pending',
        severity: 'info',
        title: `${deviceName} has ${security.pendingUpdates} pending update${security.pendingUpdates === 1 ? '' : 's'}`,
        body: 'Install them from Settings, Windows Update.',
      });
    }
  }
  return out;
}

export const OFFLINE_ALERT_HOURS = 24;
export const ONLINE_WINDOW_MINUTES = 60;
