import { describe, expect, it } from 'vitest';
import { Encryptor, newEnrollmentCode, newToken, sha256 } from '../src/lib/crypto.js';
import { evaluateRules } from '../src/lib/alertRules.js';
import { telemetrySchema } from '../src/lib/schemas.js';
import { deviceState } from '../src/lib/deviceView.js';
import { loadConfig } from '../src/config.js';

const GB = 1e9;
const baseHealth = {
  storage: [{ label: 'Disk C:', totalBytes: 100 * GB, usedBytes: 50 * GB }],
  memory: { totalBytes: 8 * GB, availableBytes: 4 * GB },
  uptimeSeconds: 10,
};

describe('crypto', () => {
  const enc = new Encryptor(Buffer.alloc(32, 1).toString('base64'));
  it('round-trips and uses a fresh IV each time', () => {
    const a = enc.encrypt('secret-token');
    const b = enc.encrypt('secret-token');
    expect(a).not.toEqual(b);
    expect(enc.decrypt(a)).toBe('secret-token');
  });
  it('rejects tampered ciphertext', () => {
    const buf = Buffer.from(enc.encrypt('x'), 'base64');
    buf[buf.length - 1] ^= 1;
    expect(() => enc.decrypt(buf.toString('base64'))).toThrow();
  });
  it('rejects keys that are not 32 bytes', () => {
    expect(() => new Encryptor(Buffer.alloc(16).toString('base64'))).toThrow();
  });
  it('makes 8-character enrollment codes without ambiguous characters', () => {
    for (let i = 0; i < 200; i++) expect(newEnrollmentCode()).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });
  it('makes unique tokens and stable hashes', () => {
    expect(newToken()).not.toBe(newToken());
    expect(sha256('a').equals(sha256('a'))).toBe(true);
  });
});

describe('alert rules', () => {
  it('flags storage at 90% and above, critical at 97%', () => {
    const warn = evaluateRules('Laptop', 'windows', { ...baseHealth, storage: [{ label: 'Disk C:', totalBytes: 100 * GB, usedBytes: 91 * GB }] }, null);
    expect(warn).toMatchObject([{ kind: 'storage_high', severity: 'warning', title: 'Laptop Disk C: is 91% full' }]);
    const crit = evaluateRules('Laptop', 'windows', { ...baseHealth, storage: [{ label: 'Disk C:', totalBytes: 100 * GB, usedBytes: 98 * GB }] }, null);
    expect(crit[0].severity).toBe('critical');
    expect(evaluateRules('Laptop', 'windows', baseHealth, null)).toEqual([]);
  });
  it('flags weak battery health', () => {
    expect(evaluateRules('P', 'android', { ...baseHealth, batteryHealthPercent: 70 }, null)[0].kind).toBe('battery_health_low');
  });
  it('flags Android screen lock and old patches, but not on Windows', () => {
    const h = { ...baseHealth, screenLockSet: false, securityPatch: '2025-01-05' };
    const kinds = evaluateRules('P', 'android', h, null, new Date('2026-11-14')).map((a) => a.kind).sort();
    expect(kinds).toEqual(['patch_old', 'screen_lock_off']);
    expect(evaluateRules('P', 'windows', h, null)).toEqual([]);
  });
  it('treats antivirus as off only when Defender is off and no third-party product exists', () => {
    expect(evaluateRules('L', 'windows', baseHealth, { realTimeProtection: false })[0].kind).toBe('antivirus_off');
    expect(evaluateRules('L', 'windows', baseHealth, { realTimeProtection: false, thirdPartyAntivirus: ['Other AV'] })).toEqual([]);
  });
  it('flags firewall profiles, BitLocker and pending updates', () => {
    const kinds = evaluateRules('L', 'windows', baseHealth, {
      firewall: { domain: true, private: false, public: false }, bitlocker: 'off', pendingUpdates: 2,
    }).map((a) => a.kind);
    expect(kinds).toEqual(['firewall_off', 'bitlocker_off', 'updates_pending']);
  });
});

describe('telemetry contract', () => {
  const ok = { collectedAt: new Date().toISOString(), agentVersion: '1', health: baseHealth };
  it('accepts a minimal report', () => expect(telemetrySchema.safeParse(ok).success).toBe(true));
  it('rejects fields outside the contract, so agents cannot send content we never collect', () => {
    expect(telemetrySchema.safeParse({ ...ok, messages: ['hi'] }).success).toBe(false);
    expect(telemetrySchema.safeParse({ ...ok, health: { ...baseHealth, location: { lat: 1 } } }).success).toBe(false);
  });
  it('rejects impossible values', () => {
    expect(telemetrySchema.safeParse({ ...ok, health: { ...baseHealth, batteryPercent: 140 } }).success).toBe(false);
    expect(telemetrySchema.safeParse({ ...ok, usage: [{ appKey: 'a', day: '2026-11-01', foregroundSeconds: 90000 }] }).success).toBe(false);
  });
});

describe('device state', () => {
  const now = new Date('2026-11-14T12:00:00Z');
  const recent = new Date('2026-11-14T11:50:00Z');
  it('derives a readable state', () => {
    expect(deviceState({ status: 'paused', last_seen_at: recent, open_alerts: 0, has_telemetry: true }, now)).toBe('paused');
    expect(deviceState({ status: 'active', last_seen_at: recent, open_alerts: 0, has_telemetry: false }, now)).toBe('waiting');
    expect(deviceState({ status: 'active', last_seen_at: new Date('2026-11-14T09:00:00Z'), open_alerts: 0, has_telemetry: true }, now)).toBe('offline');
    expect(deviceState({ status: 'active', last_seen_at: recent, open_alerts: 2, has_telemetry: true }, now)).toBe('needs_attention');
    expect(deviceState({ status: 'active', last_seen_at: recent, open_alerts: 0, has_telemetry: true }, now)).toBe('healthy');
  });
});

describe('production config', () => {
  const base = {
    NODE_ENV: 'production', DATABASE_URL: 'postgres://u:p@localhost:5432/kosh',
    APP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'), APP_ORIGIN: 'https://app.example.in',
  };
  it('refuses to start without data region and grievance officer', () => {
    expect(() => loadConfig(base)).toThrow(/DATA_REGION[\s\S]*GRIEVANCE_OFFICER_NAME[\s\S]*GRIEVANCE_OFFICER_EMAIL/);
  });
  it('accepts a complete production config', () => {
    const c = loadConfig({ ...base, DATA_REGION: 'Singapore', GRIEVANCE_OFFICER_NAME: 'A Officer', GRIEVANCE_OFFICER_EMAIL: 'grievance@example.in' });
    expect(c.DATA_REGION).toBe('Singapore');
  });
  it('treats empty values as not set, so an unconfigured Instagram does not stop the server', () => {
    const c = loadConfig({ ...base, NODE_ENV: 'development', INSTAGRAM_APP_ID: '', INSTAGRAM_APP_SECRET: '', INSTAGRAM_REDIRECT_URI: '', DATA_REGION: '' });
    expect(c.INSTAGRAM_REDIRECT_URI).toBeUndefined();
    expect(c.DATA_REGION).toBe('Not configured');
  });
  it('requires APP_ORIGIN in production, or takes it from Render', () => {
    const full = { ...base, DATA_REGION: 'Singapore', GRIEVANCE_OFFICER_NAME: 'A Officer', GRIEVANCE_OFFICER_EMAIL: 'grievance@example.in' };
    expect(() => loadConfig({ ...full, APP_ORIGIN: '' })).toThrow(/APP_ORIGIN/);
    expect(loadConfig({ ...full, APP_ORIGIN: undefined, RENDER_EXTERNAL_URL: 'https://kosh.onrender.com' }).APP_ORIGIN).toBe('https://kosh.onrender.com');
    expect(loadConfig({ ...full, RENDER_EXTERNAL_URL: 'https://kosh.onrender.com' }).APP_ORIGIN).toBe('https://app.example.in');
    expect(loadConfig({ ...full, APP_ORIGIN: 'https://app.example.in/' }).APP_ORIGIN).toBe('https://app.example.in');
  });
  it('rejects an invalid grievance email', () => {
    expect(() => loadConfig({ ...base, DATA_REGION: 'Singapore', GRIEVANCE_OFFICER_NAME: 'A Officer', GRIEVANCE_OFFICER_EMAIL: 'not-an-email' })).toThrow(/GRIEVANCE_OFFICER_EMAIL/);
  });
});
