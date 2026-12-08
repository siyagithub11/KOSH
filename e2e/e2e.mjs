import { chromium } from 'playwright';
import { authenticator } from 'otplib';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const BASE = process.env.KOSH_BASE ?? 'http://127.0.0.1:4000';
const OUT = process.env.KOSH_SHOTS ?? new URL('./shots', import.meta.url).pathname;
const GB = 1e9;
mkdirSync(OUT, { recursive: true });
const email = `asha+${Date.now()}@example.com`;
const password = 'correct horse battery staple';
const consoleErrors = [];
const steps = [];
const step = (s) => { steps.push(s); console.log('✓', s); };

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(String(e)));

async function agent(path, body, token) {
  const r = await fetch(BASE + '/api/v1' + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), 'user-agent': 'Kosh-Android/1.0.0' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
async function newCode(platform) {
  await page.goto(BASE + '/devices/add');
  await page.getByText(platform === 'android' ? 'Android phone or tablet' : 'Windows PC').click();
  await page.getByRole('button', { name: 'Create code' }).click();
  const code = (await page.locator('.code-display').textContent()).trim();
  assert.match(code, /^[A-Z0-9]{8}$/);
  return code;
}
const days = [...Array(7)].map((_, i) => new Date(Date.now() - (6 - i) * 86400000).toISOString().slice(0, 10));

// 1. Sign up
await page.goto(BASE + '/');
await page.waitForURL('**/signin');
await page.getByRole('link', { name: 'Create an account' }).click();
await page.getByLabel('Your name').fill('Asha');
await page.getByLabel('Email').fill(email);
await page.getByLabel('Password').fill('short');
await page.getByRole('checkbox').check();
await page.getByRole('button', { name: 'Create account' }).click();
await page.getByText('Use at least 12 characters').waitFor();
step('sign-up shows a field error for a short password');
await page.getByLabel('Password').fill(password);
await page.getByRole('button', { name: 'Create account' }).click();
await page.waitForURL('**/devices/add');
step('sign-up lands on Add device');

// 2. Enroll an Android phone and a Windows laptop with codes read from the UI
const aCode = await newCode('android');
const wrong = await agent('/agent/enroll', { code: aCode, platform: 'windows', name: 'x', agentVersion: '1.0.0', consents: { apps: true, usage: true, security: true } });
assert.equal(wrong.status, 409);
const phone = await agent('/agent/enroll', { code: aCode, platform: 'android', name: 'Personal phone', manufacturer: 'Google', model: 'Pixel 8', osVersion: 'Android 15', agentVersion: '1.0.0', consents: { apps: true, usage: true, security: false } });
assert.equal(phone.status, 201); assert.equal(phone.body.reportsTo, email);
step('Android agent enrolled with the code from the dashboard; wrong platform refused');

const pr = await agent('/agent/telemetry', {
  collectedAt: new Date().toISOString(), agentVersion: '1.0.0', osVersion: 'Android 15',
  health: { batteryPercent: 78, charging: false, batteryHealthPercent: 92, batteryTempC: 31.5, storage: [{ label: 'Internal storage', totalBytes: 128 * GB, usedBytes: 78 * GB }], memory: { totalBytes: 8 * GB, availableBytes: 3.1 * GB }, uptimeSeconds: 52000, networkType: 'wifi', screenLockSet: true, securityPatch: days[0].slice(0, 8) + '01' },
  apps: [
    { key: 'com.whatsapp', name: 'WhatsApp', publisher: 'WhatsApp LLC', version: '2.24.23', sizeBytes: 310e6, installedAt: '2025-03-02T10:00:00Z', permissions: ['camera', 'microphone', 'contacts', 'location'] },
    { key: 'com.instagram.android', name: 'Instagram', publisher: 'Instagram', version: '356.0', sizeBytes: 420e6, installedAt: '2025-03-02T10:00:00Z', permissions: ['camera', 'microphone'] },
    { key: 'com.google.android.youtube', name: 'YouTube', publisher: 'Google LLC', version: '19.45', sizeBytes: 250e6, permissions: [] },
    { key: 'com.android.settings', name: 'Settings', isSystem: true },
  ],
  usage: days.flatMap((d, i) => [
    { appKey: 'com.whatsapp', day: d, foregroundSeconds: 2400 + i * 200, launches: 30 },
    { appKey: 'com.instagram.android', day: d, foregroundSeconds: 3000 - i * 150, launches: 14 },
    { appKey: 'com.google.android.youtube', day: d, foregroundSeconds: 1800 + (i % 3) * 600, launches: 4 },
  ]),
}, phone.body.deviceToken);
assert.equal(pr.status, 200);
step(`Android report stored: ${pr.body.stored.join(', ')}`);

const wCode = await newCode('windows');
const laptop = await agent('/agent/enroll', { code: wCode, platform: 'windows', name: 'Work laptop', manufacturer: 'Dell', model: 'Latitude 7440', osVersion: 'Windows 11 Pro', osBuild: '22631', agentVersion: '1.0.0', consents: { apps: true, usage: true, security: true } });
const wr = await agent('/agent/telemetry', {
  collectedAt: new Date().toISOString(), agentVersion: '1.0.0',
  health: { batteryPercent: 92, charging: true, batteryHealthPercent: 87, batteryCycleCount: 212, storage: [{ label: 'Disk C:', totalBytes: 476 * GB, usedBytes: 447 * GB }], memory: { totalBytes: 16 * GB, availableBytes: 6.7 * GB }, cpu: { model: 'Intel Core i7-1365U', loadPercent: 18 }, uptimeSeconds: 260000, networkType: 'wifi' },
  security: { defenderEnabled: true, realTimeProtection: true, definitionsAgeDays: 0.5, firewall: { domain: true, private: true, public: true }, bitlocker: 'off', secureBoot: true, tpmPresent: true, pendingUpdates: 2 },
  apps: [
    { key: 'Google Chrome|Google LLC', name: 'Google Chrome', publisher: 'Google LLC', version: '131.0.6778.86', sizeBytes: 1.1e9, startsAtLogin: false, installedAt: '2025-01-10T00:00:00Z' },
    { key: 'Microsoft Visual Studio Code|Microsoft Corporation', name: 'Microsoft Visual Studio Code', publisher: 'Microsoft Corporation', version: '1.95.3', sizeBytes: 640e6, startsAtLogin: false },
    { key: 'Zoom Workplace|Zoom', name: 'Zoom Workplace', publisher: 'Zoom Video Communications', version: '6.2.11', sizeBytes: 410e6, startsAtLogin: true },
  ],
  usage: [{ appKey: 'Google Chrome|Google LLC', day: days[6], foregroundSeconds: 7500 }],
}, laptop.body.deviceToken);
assert.deepEqual(wr.body.alertsOpened.sort(), ['bitlocker_off', 'storage_high', 'updates_pending']);
step('Windows report opened storage, BitLocker and update alerts');

// 3. Overview
await page.goto(BASE + '/');
await page.getByText('Personal phone').waitFor();
await page.getByText('Needs attention').first().waitFor();
await page.getByText('Work laptop Disk C: is 94% full').waitFor();
await page.screenshot({ path: `${OUT}/01-overview-desktop.png`, fullPage: true });
step('overview shows both devices, state chips and alerts');

// 4. Device detail tabs
await page.getByRole('link', { name: /Work laptop/ }).first().click();
await page.getByRole('heading', { name: 'Work laptop' }).waitFor();
await page.screenshot({ path: `${OUT}/02-device-health.png`, fullPage: true });
await page.getByRole('tab', { name: 'Security' }).click();
await page.getByText('BitLocker on system drive').waitFor();
await page.screenshot({ path: `${OUT}/03-device-security.png`, fullPage: true });
await page.getByRole('tab', { name: 'Apps' }).click();
await page.getByText('Zoom Workplace').waitFor();
step('Windows detail shows health, security and apps');

await page.goto(BASE + '/');
await page.getByRole('link', { name: /Personal phone/ }).click();
await page.getByRole('tab', { name: 'Apps' }).click();
await page.getByRole('cell', { name: 'Camera, Microphone, Contacts, Location' }).waitFor();
assert.equal(await page.locator('table').getByText('Settings', { exact: true }).count(), 0, 'system apps hidden by default');
await page.screenshot({ path: `${OUT}/04-android-apps.png`, fullPage: true });
await page.getByRole('tab', { name: 'Usage' }).click();
await page.getByText('Screen time, last 7 days').waitFor();
await page.screenshot({ path: `${OUT}/05-android-usage.png`, fullPage: true });
step('Android apps show sensitive permissions; usage chart renders');

// 5. Withdraw consent from the dashboard
await page.getByRole('tab', { name: 'What it shares' }).click();
const appsSwitch = page.getByRole('switch', { name: 'Installed apps' });
assert.equal(await appsSwitch.isChecked(), true);
assert.equal(await page.getByRole('switch', { name: 'Device health' }).isDisabled(), true);
await appsSwitch.click();
await page.getByText('Installed apps turned off and deleted').waitFor();
await page.screenshot({ path: `${OUT}/06-consent.png`, fullPage: true });
await page.getByRole('tab', { name: 'Apps' }).click();
await page.getByText(/Installed apps are turned off/).waitFor();
const cfg = await (await fetch(BASE + '/api/v1/agent/config', { headers: { authorization: `Bearer ${phone.body.deviceToken}` } })).json();
assert.equal(cfg.consents.apps, false);
step('turning off Installed apps deletes them and the agent sees the change');

// 6. Privacy center
await page.getByRole('link', { name: 'Privacy center' }).click();
await page.getByRole('heading', { name: 'Access log' }).waitFor();
await page.getByText('Stopped installed apps').first().waitFor();
await page.screenshot({ path: `${OUT}/07-privacy.png`, fullPage: true });
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export everything' }).click()]);
const exported = JSON.parse(await (await import('node:fs/promises')).readFile(await download.path(), 'utf8'));
assert.equal(exported.devices.length, 2);
step('privacy center shows consents and the access log; export downloads all data');

// 7. Two-step verification end to end
await page.getByRole('link', { name: 'Settings' }).click();
await page.getByRole('button', { name: 'Set up two-step verification' }).click();
const secret = (await page.locator('code').textContent()).trim();
await page.getByLabel('Code').fill(authenticator.generate(secret));
await page.getByRole('button', { name: 'Turn on' }).click();
await page.getByText('Two-step verification is on').waitFor();
await page.screenshot({ path: `${OUT}/08-settings.png`, fullPage: true });
await page.getByRole('main').getByRole('button', { name: 'Sign out' }).last().click();
await page.waitForURL('**/signin');
await page.getByLabel('Email').fill(email);
await page.getByLabel('Password').fill(password);
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForURL('**/verify');
await page.getByLabel('Authentication code').fill('000000');
await page.getByRole('button', { name: 'Verify' }).click();
await page.getByRole('alert').waitFor();
await page.getByLabel('Authentication code').fill(authenticator.generate(secret));
await page.getByRole('button', { name: 'Verify' }).click();
await page.waitForURL(BASE + '/');
step('MFA: enable, sign out, wrong code refused, right code signs in');

// 8. Mobile layout
const m = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await page.context().storageState() });
const mp = await m.newPage();
mp.on('pageerror', (e) => consoleErrors.push(String(e)));
await mp.goto(BASE + '/');
await mp.getByText('Personal phone').waitFor();
const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
assert.ok(overflow <= 0, `page scrolls sideways by ${overflow}px on mobile`);
await mp.screenshot({ path: `${OUT}/09-overview-mobile.png`, fullPage: true });
await mp.goto(BASE + '/privacy');
await mp.getByRole('heading', { name: 'Access log' }).waitFor();
const overflow2 = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
assert.ok(overflow2 <= 0, `privacy scrolls sideways by ${overflow2}px`);
await mp.screenshot({ path: `${OUT}/10-privacy-mobile.png`, fullPage: true });
step('mobile layout has no sideways scrolling');

// 9. Remove device revokes the agent
await page.goto(BASE + '/');
await page.getByRole('link', { name: /Personal phone/ }).click();
await page.getByRole('button', { name: 'Remove device' }).click();
await page.getByRole('button', { name: 'Remove device and data' }).click();
await page.waitForURL(BASE + '/');
const after = await agent('/agent/telemetry', { collectedAt: new Date().toISOString(), agentVersion: '1', health: { storage: [{ label: 'x', totalBytes: 1, usedBytes: 0 }], memory: { totalBytes: 1, availableBytes: 1 }, uptimeSeconds: 1 } }, phone.body.deviceToken);
assert.equal(after.status, 401);
step('removing a device revokes its token immediately');

assert.deepEqual(consoleErrors, [], 'browser console errors: ' + consoleErrors.join('\n'));
step('no browser console errors');
await browser.close();
console.log(`\nE2E PASSED: ${steps.length} checks`);
