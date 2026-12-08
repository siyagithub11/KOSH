import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { authenticator } from 'otplib';
import { Browser, GB, agentPost, enrollDevice, makeApp, resetDatabase, signUp, telemetry, type TestCtx } from './helpers.js';
import { runOfflineCheck, runRetention } from '../src/jobs/maintenance.js';

let ctx: TestCtx;
beforeAll(async () => { await resetDatabase(); ctx = await makeApp(); });
afterAll(async () => { await ctx.app.close(); await ctx.db.end(); });
beforeEach(async () => {
  await ctx.db.query('TRUNCATE users, audit_log, consent_events RESTART IDENTITY CASCADE');
});

describe('accounts and sessions', () => {
  it('signs up, rejects duplicates and weak passwords', async () => {
    const b = await signUp(ctx.app, 'asha@example.com');
    const me = await b.get('/api/v1/auth/me');
    expect(me.json().user).toMatchObject({ email: 'asha@example.com', mfaEnabled: false });

    const dup = await new Browser(ctx.app).post('/api/v1/auth/signup', { email: 'ASHA@example.com', password: 'another long password', displayName: 'A', acceptPrivacyNotice: true });
    expect(dup.statusCode).toBe(409);
    const weak = await new Browser(ctx.app).post('/api/v1/auth/signup', { email: 'b@example.com', password: 'short', displayName: 'B', acceptPrivacyNotice: true });
    expect(weak.statusCode).toBe(400);
    expect(weak.json().error.fields[0].path).toBe('password');
    const noConsent = await new Browser(ctx.app).post('/api/v1/auth/signup', { email: 'c@example.com', password: 'a long enough pass', displayName: 'C', acceptPrivacyNotice: false });
    expect(noConsent.statusCode).toBe(400);
  });

  it('signs in and out; wrong passwords fail with the same message for unknown emails', async () => {
    await signUp(ctx.app, 'asha@example.com');
    const b = new Browser(ctx.app);
    const wrong = await b.post('/api/v1/auth/login', { email: 'asha@example.com', password: 'nope nope nope' });
    const unknown = await b.post('/api/v1/auth/login', { email: 'ghost@example.com', password: 'nope nope nope' });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.json().error.message).toBe(wrong.json().error.message);
    const ok = await b.post('/api/v1/auth/login', { email: 'asha@example.com', password: 'correct horse battery' });
    expect(ok.json()).toEqual({ mfaRequired: false });
    expect((await b.get('/api/v1/devices')).statusCode).toBe(200);
    await b.post('/api/v1/auth/logout');
    expect((await b.get('/api/v1/devices')).statusCode).toBe(401);
  });

  it('blocks cross-site state changes (CSRF) and anonymous access', async () => {
    const b = await signUp(ctx.app, 'asha@example.com');
    const evil = await b.req('POST', '/api/v1/enrollments', { platform: 'android' }, { origin: 'https://evil.example' });
    expect(evil.statusCode).toBe(403);
    expect(evil.json().error.code).toBe('bad_origin');
    expect((await new Browser(ctx.app).get('/api/v1/overview')).statusCode).toBe(401);
  });

  it('enforces two-step verification once enabled', async () => {
    const b = await signUp(ctx.app, 'asha@example.com');
    const setup = (await b.post('/api/v1/auth/mfa/setup')).json();
    expect(setup.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect((await b.post('/api/v1/auth/mfa/enable', { code: '000000' })).statusCode).toBe(400);
    expect((await b.post('/api/v1/auth/mfa/enable', { code: authenticator.generate(setup.secret) })).statusCode).toBe(200);

    const b2 = new Browser(ctx.app);
    expect((await b2.post('/api/v1/auth/login', { email: 'asha@example.com', password: 'correct horse battery' })).json()).toEqual({ mfaRequired: true });
    const blocked = await b2.get('/api/v1/devices');
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('mfa_required');
    expect((await b2.post('/api/v1/auth/mfa/verify', { code: '123456' })).statusCode).toBe(401);
    expect((await b2.post('/api/v1/auth/mfa/verify', { code: authenticator.generate(setup.secret) })).statusCode).toBe(200);
    expect((await b2.get('/api/v1/devices')).statusCode).toBe(200);

    // The secret is stored encrypted, never in plain text.
    const { rows } = await ctx.db.query('SELECT mfa_secret_enc FROM users');
    expect(rows[0].mfa_secret_enc).not.toContain(setup.secret);
  });

  it('lists and revokes sessions; a password change signs out other sessions', async () => {
    const a = await signUp(ctx.app, 'asha@example.com');
    const other = new Browser(ctx.app);
    await other.post('/api/v1/auth/login', { email: 'asha@example.com', password: 'correct horse battery' });
    const list = (await a.get('/api/v1/auth/sessions')).json().sessions;
    expect(list).toHaveLength(2);
    expect(list.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    const change = await a.post('/api/v1/auth/password', { currentPassword: 'correct horse battery', newPassword: 'a brand new long password' });
    expect(change.statusCode).toBe(200);
    expect((await other.get('/api/v1/devices')).statusCode).toBe(401);
    expect((await a.get('/api/v1/devices')).statusCode).toBe(200);
  });
});

describe('enrollment and telemetry', () => {
  it('enrolls with a single-use, platform-bound code', async () => {
    const owner = await signUp(ctx.app, 'asha@example.com');
    const { code } = (await owner.post('/api/v1/enrollments', { platform: 'android' })).json();
    const base = { code, name: 'Phone', agentVersion: '1.0.0', consents: { apps: true, usage: true, security: false } };
    const wrong = await ctx.app.inject({ method: 'POST', url: '/api/v1/agent/enroll', payload: { ...base, platform: 'windows' } });
    expect(wrong.statusCode).toBe(409);
    const ok = await ctx.app.inject({ method: 'POST', url: '/api/v1/agent/enroll', payload: { ...base, platform: 'android', code: code.toLowerCase() } });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().reportsTo).toBe('asha@example.com');
    const reuse = await ctx.app.inject({ method: 'POST', url: '/api/v1/agent/enroll', payload: { ...base, platform: 'android' } });
    expect(reuse.statusCode).toBe(403);
  });

  it('expired codes are refused', async () => {
    const owner = await signUp(ctx.app, 'asha@example.com');
    const { code } = (await owner.post('/api/v1/enrollments', { platform: 'android' })).json();
    await ctx.db.query(`UPDATE enrollment_codes SET expires_at = now() - interval '1 minute'`);
    const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/agent/enroll', payload: { code, platform: 'android', name: 'P', agentVersion: '1', consents: { apps: true, usage: true, security: true } } });
    expect(res.statusCode).toBe(403);
  });

  it('stores only consented categories and opens and resolves alerts', async () => {
    const owner = await signUp(ctx.app, 'asha@example.com');
    const dev = await enrollDevice(ctx.app, owner, 'windows', { apps: true, usage: false, security: true });

    const report = telemetry({
      security: { realTimeProtection: true, firewall: { domain: true, private: true, public: true }, bitlocker: 'on', pendingUpdates: 0 },
      apps: [
        { key: 'chrome', name: 'Google Chrome', publisher: 'Google LLC', version: '131.0', sizeBytes: 1100000000 },
        { key: 'code', name: 'Visual Studio Code', publisher: 'Microsoft', version: '1.95' },
      ],
      usage: [{ appKey: 'chrome', day: '2026-11-13', foregroundSeconds: 7500 }],
    }, { storage: [{ label: 'Disk C:', totalBytes: 476 * GB, usedBytes: 447 * GB }] });
    const res = await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', report);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ accepted: true, stored: ['health', 'security', 'apps'], ignored: ['usage'], alertsOpened: ['storage_high'] });

    const detail = (await owner.get(`/api/v1/devices/${dev.deviceId}`)).json().device;
    expect(detail.state).toBe('needs_attention');
    expect(detail.consents).toEqual({ health: true, apps: true, usage: false, security: true });
    const apps = (await owner.get(`/api/v1/devices/${dev.deviceId}/apps`)).json().apps;
    expect(apps.map((a: { name: string }) => a.name)).toEqual(['Google Chrome', 'Visual Studio Code']);
    expect((await ctx.db.query('SELECT count(*)::int AS n FROM app_usage_daily')).rows[0].n).toBe(0);

    // Disk cleaned up: the alert resolves on the next report. An uninstalled app disappears.
    const fixed = await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry({ apps: [{ key: 'chrome', name: 'Google Chrome' }] }));
    expect(fixed.json().alertsResolved).toEqual(['storage_high']);
    expect((await owner.get(`/api/v1/devices/${dev.deviceId}`)).json().device.state).toBe('healthy');
    expect((await owner.get(`/api/v1/devices/${dev.deviceId}/apps`)).json().apps).toHaveLength(1);
  });

  it('withdrawing consent deletes collected data and stops future collection', async () => {
    const owner = await signUp(ctx.app, 'asha@example.com');
    const dev = await enrollDevice(ctx.app, owner, 'android');
    await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry({
      apps: [{ key: 'com.whatsapp', name: 'WhatsApp', permissions: ['camera', 'contacts'] }],
      usage: [{ appKey: 'com.whatsapp', day: '2026-11-13', foregroundSeconds: 1800, launches: 12 }],
    }));
    expect((await owner.get(`/api/v1/devices/${dev.deviceId}/apps`)).json().apps[0]).toMatchObject({ name: 'WhatsApp', permissions: ['camera', 'contacts'] });

    const off = await owner.put(`/api/v1/devices/${dev.deviceId}/consents/apps`, { enabled: false });
    expect(off.json().consents.apps).toBe(false);
    expect((await owner.get(`/api/v1/devices/${dev.deviceId}/apps`)).json().apps).toHaveLength(0);
    await owner.put(`/api/v1/devices/${dev.deviceId}/consents/usage`, { enabled: false });
    expect((await ctx.db.query('SELECT count(*)::int AS n FROM app_usage_daily')).rows[0].n).toBe(0);

    const next = await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry({ apps: [{ key: 'x', name: 'X' }] }));
    expect(next.json().ignored).toEqual(['apps']);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/v1/agent/config', headers: { authorization: `Bearer ${dev.deviceToken}` } })).json().consents.apps).toBe(false);

    const required = await owner.put(`/api/v1/devices/${dev.deviceId}/consents/health`, { enabled: false });
    expect(required.statusCode).toBe(400);
    const history = await ctx.db.query('SELECT category, enabled, source FROM consent_events ORDER BY id');
    expect(history.rows.slice(-2)).toEqual([
      { category: 'apps', enabled: false, source: 'dashboard' }, { category: 'usage', enabled: false, source: 'dashboard' },
    ]);
  });

  it('rejects malformed reports and fields outside the contract', async () => {
    const owner = await signUp(ctx.app, 'asha@example.com');
    const dev = await enrollDevice(ctx.app, owner, 'android');
    const res = await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', { ...telemetry(), notifications: ['secret'] });
    expect(res.statusCode).toBe(400);
    expect((await agentPost(ctx.app, 'not-a-token', '/api/v1/agent/telemetry', telemetry())).statusCode).toBe(401);
  });

  it('pausing stops collection until resumed', async () => {
    const owner = await signUp(ctx.app, 'asha@example.com');
    const dev = await enrollDevice(ctx.app, owner, 'android');
    await owner.post(`/api/v1/devices/${dev.deviceId}/pause`);
    const paused = await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry());
    expect(paused.statusCode).toBe(202);
    expect((await ctx.db.query('SELECT count(*)::int AS n FROM telemetry_snapshots')).rows[0].n).toBe(0);
    await owner.post(`/api/v1/devices/${dev.deviceId}/resume`);
    expect((await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry())).json().accepted).toBe(true);
  });

  it('removing a device deletes its data and revokes its token', async () => {
    const owner = await signUp(ctx.app, 'asha@example.com');
    const dev = await enrollDevice(ctx.app, owner, 'android');
    await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry());
    expect((await owner.del(`/api/v1/devices/${dev.deviceId}`)).statusCode).toBe(200);
    expect((await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry())).statusCode).toBe(401);
    expect((await ctx.db.query('SELECT count(*)::int AS n FROM telemetry_snapshots')).rows[0].n).toBe(0);
  });
});

describe('isolation between accounts', () => {
  it('one user can never read or change another user\'s device', async () => {
    const asha = await signUp(ctx.app, 'asha@example.com');
    const ravi = await signUp(ctx.app, 'ravi@example.com');
    const dev = await enrollDevice(ctx.app, asha, 'android');
    await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry());
    for (const url of [`/api/v1/devices/${dev.deviceId}`, `/api/v1/devices/${dev.deviceId}/apps`, `/api/v1/devices/${dev.deviceId}/usage`, `/api/v1/devices/${dev.deviceId}/access-log`]) {
      expect((await ravi.get(url)).statusCode).toBe(404);
    }
    expect((await ravi.put(`/api/v1/devices/${dev.deviceId}/consents/apps`, { enabled: false })).statusCode).toBe(404);
    expect((await ravi.post(`/api/v1/devices/${dev.deviceId}/pause`)).statusCode).toBe(404);
    expect((await ravi.del(`/api/v1/devices/${dev.deviceId}`)).statusCode).toBe(404);
    expect((await ravi.get('/api/v1/overview')).json().devices).toEqual([]);
    expect((await ravi.get('/api/v1/devices/not-a-uuid')).statusCode).toBe(404);
  });
});

describe('privacy center', () => {
  it('logs every read in an access log that cannot be edited', async () => {
    const owner = await signUp(ctx.app, 'asha@example.com');
    const dev = await enrollDevice(ctx.app, owner, 'android');
    await owner.get(`/api/v1/devices/${dev.deviceId}`);
    await owner.get(`/api/v1/devices/${dev.deviceId}/apps`);
    const log = (await owner.get('/api/v1/privacy/access-log')).json().entries;
    expect(log.slice(0, 2).map((e: { action: string }) => e.action)).toEqual(['device.apps_viewed', 'device.viewed']);
    expect(log[0].targetName).toBe('Personal phone');
    await expect(ctx.db.query(`UPDATE audit_log SET action = 'tampered'`)).rejects.toThrow(/immutable/);
    const perDevice = (await owner.get(`/api/v1/devices/${dev.deviceId}/access-log`)).json().entries;
    expect(perDevice.some((e: { action: string }) => e.action === 'device.enrolled')).toBe(true);
  });

  it('exports all data and deletes the account completely', async () => {
    const owner = await signUp(ctx.app, 'asha@example.com');
    const dev = await enrollDevice(ctx.app, owner, 'windows');
    await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry({ apps: [{ key: 'a', name: 'App' }] }));
    const exp = await owner.get('/api/v1/privacy/export');
    expect(exp.headers['content-disposition']).toMatch(/attachment; filename="kosh-export-/);
    const data = JSON.parse(exp.body);
    expect(data.account.email).toBe('asha@example.com');
    expect(data.devices).toHaveLength(1);
    expect(data.installedApps).toHaveLength(1);
    expect(data.consentHistory.length).toBeGreaterThan(0);

    expect((await owner.del('/api/v1/account', { password: 'wrong', confirm: 'DELETE' })).statusCode).toBe(403);
    expect((await owner.del('/api/v1/account', { password: 'correct horse battery', confirm: 'DELETE' })).statusCode).toBe(200);
    for (const t of ['users', 'devices', 'telemetry_snapshots', 'installed_apps', 'audit_log', 'sessions']) {
      expect((await ctx.db.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n).toBe(0);
    }
    expect((await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry())).statusCode).toBe(401);
  });
});

describe('maintenance jobs', () => {
  it('removes expired data and raises then clears offline alerts', async () => {
    const owner = await signUp(ctx.app, 'asha@example.com');
    const dev = await enrollDevice(ctx.app, owner, 'android');
    await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry({ collectedAt: new Date(Date.now() - 100 * 86_400_000).toISOString() }));
    await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry());
    const removed = await runRetention(ctx.db);
    expect(removed.telemetry).toBe(1);

    await ctx.db.query(`UPDATE devices SET last_seen_at = now() - interval '30 hours'`);
    expect(await runOfflineCheck(ctx.db)).toBe(1);
    expect(await runOfflineCheck(ctx.db)).toBe(0); // no duplicate
    const open = (await owner.get('/api/v1/alerts')).json().alerts;
    expect(open[0]).toMatchObject({ kind: 'device_offline', severity: 'info' });
    await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry());
    expect((await owner.get('/api/v1/alerts')).json().alerts).toHaveLength(0);
  });

  it('lets the owner dismiss an alert', async () => {
    const owner = await signUp(ctx.app, 'asha@example.com');
    const dev = await enrollDevice(ctx.app, owner, 'android');
    await agentPost(ctx.app, dev.deviceToken, '/api/v1/agent/telemetry', telemetry({}, { screenLockSet: false }));
    const [alert] = (await owner.get('/api/v1/alerts')).json().alerts;
    expect(alert.kind).toBe('screen_lock_off');
    expect((await owner.post(`/api/v1/alerts/${alert.id}/dismiss`)).statusCode).toBe(200);
    expect((await owner.get('/api/v1/alerts')).json().alerts).toHaveLength(0);
  });
});
