# Kosh API reference

Base path: `/api/v1`. All bodies are JSON. Version 0.1.2.

## Conventions

**Errors** always have this shape, with a plain-language `message` safe to show to people:

```json
{ "error": { "code": "validation_failed", "message": "Some fields are invalid.",
             "fields": [{ "path": "password", "message": "Use at least 12 characters" }] } }
```

| Status | Meaning |
| --- | --- |
| 400 | Invalid input (`validation_failed`, or a specific code) |
| 401 | Not signed in, or device token invalid or revoked |
| 403 | Signed in but not allowed: `mfa_required`, `bad_origin`, `wrong_password`, `invalid_code` |
| 404 | Not found, or not yours (the API never reveals that another user's object exists) |
| 409 | Conflict: `email_taken`, `wrong_platform`, `mfa_already_enabled` |
| 429 | `rate_limited` |
| 502 / 503 | Upstream service failed (`instagram_error`) or not configured (`integration_not_configured`) |

**Dashboard authentication** uses an HTTP-only session cookie `kosh_session` (SameSite=Lax, Secure in production). State-changing requests must come from `APP_ORIGIN`; other origins get `403 bad_origin`. Sessions last 14 days by default. When two-step verification is on, a new session can only call `/auth/me`, `/auth/mfa/verify` and `/auth/logout` until the code is entered.

**Agent authentication** uses `Authorization: Bearer <deviceToken>`, issued once at enrollment. The server stores only its SHA-256 hash.

**Audit:** every read of device data and every security-relevant action is written to the owner's access log.

## Accounts and sessions

| Method and path | Body | Returns |
| --- | --- | --- |
| `POST /auth/signup` | `email`, `password` (12-256 chars), `displayName`, `acceptPrivacyNotice: true` | `201 { user }`, sets cookie |
| `POST /auth/login` | `email`, `password` | `{ mfaRequired }`, sets cookie |
| `POST /auth/mfa/verify` | `code` (6 digits) | `{ ok }` |
| `POST /auth/logout` | | `{ ok }`, clears cookie |
| `GET /auth/me` | | `{ user: { id, email, displayName, mfaEnabled }, mfaPending }` |
| `PATCH /auth/me` | `displayName` | `{ ok }` |
| `POST /auth/password` | `currentPassword`, `newPassword` | `{ ok }`; signs out all other sessions |
| `POST /auth/mfa/setup` | | `{ secret, otpauthUrl, qrDataUrl }` (not active until enabled) |
| `POST /auth/mfa/enable` | `code` | `{ ok }` |
| `POST /auth/mfa/disable` | `code`, `password` | `{ ok }` |
| `GET /auth/sessions` | | `{ sessions: [{ id, ip, userAgent, createdAt, lastSeenAt, current }] }` |
| `DELETE /auth/sessions/:id` | | `{ ok }` |

Sign-up, sign-in, MFA and password changes are limited to `AUTH_RATE_LIMIT_MAX` attempts per IP per 15 minutes (default 10).

## Devices

| Method and path | Body | Returns |
| --- | --- | --- |
| `POST /enrollments` | `platform`: `android` or `windows` | `201 { code, platform, expiresAt }`; 8 characters, single use, 15 minutes |
| `GET /overview` | | `{ devices, alerts (open, max 20), integrations, sharing }` |
| `GET /devices` | | `{ devices }` |
| `GET /devices/:id` | | `{ device }` including `consents` |
| `PATCH /devices/:id` | `name` | `{ ok }` |
| `POST /devices/:id/pause` | | `{ ok, status: "paused" }`; agent reports are refused until resumed |
| `POST /devices/:id/resume` | | `{ ok, status: "active" }` |
| `DELETE /devices/:id` | | `{ ok }`; deletes all its data and revokes its token |
| `GET /devices/:id/apps` | | `{ apps: [{ key, name, publisher, version, installedAt, updatedAt, sizeBytes, isSystem, startsAtLogin, permissions, usage: { latestDaySeconds, last7DaysSeconds, lastUsedAt } }] }` |
| `GET /devices/:id/usage?days=7` | | `{ days: [{ day, seconds }] }` (1-90 days) |
| `GET /devices/:id/access-log` | | `{ entries }` (latest 20 for this device) |
| `PUT /devices/:id/consents/:category` | `enabled` | `{ consents }`; `category` is `apps`, `usage` or `security` |

A device object:

```json
{ "id": "uuid", "name": "Work laptop", "platform": "windows", "manufacturer": "Dell", "model": "Latitude 7440",
  "osVersion": "Windows 11 Pro", "osBuild": "22631", "agentVersion": "1.0.0", "status": "active",
  "state": "needs_attention", "enrolledAt": "…", "lastSeenAt": "…", "lastCollectedAt": "…",
  "health": { "…": "see telemetry" }, "security": { "…": "see telemetry" }, "openAlerts": 2 }
```

`state` is `healthy`, `needs_attention` (open warning or critical alert), `offline` (no check-in for 60 minutes), `paused`, or `waiting` (no report yet).

**Consent rules:** `health` is required while enrolled and cannot be turned off; remove the device instead. Turning `apps` or `usage` off deletes the stored apps or usage at once. Turning `security` off clears stored security fields and closes security alerts. Each change is recorded in `consent_events`.

## Alerts

| Method and path | Returns |
| --- | --- |
| `GET /alerts?status=open\|resolved\|all` | `{ alerts: [{ id, deviceId, deviceName, kind, severity, title, body, createdAt, resolvedAt }] }` |
| `POST /alerts/:id/dismiss` | `{ ok }`; a rule alert reopens on the next report if the problem remains |

| Kind | Severity | Raised when |
| --- | --- | --- |
| `storage_high` | warning, critical at 97% | Any volume at 90% or more |
| `battery_health_low` | warning | Battery health under 80% |
| `screen_lock_off` | warning | Android with no PIN, pattern or password |
| `patch_old` | warning | Android security patch older than 90 days |
| `antivirus_off` | critical | Defender real-time protection off and no other antivirus |
| `firewall_off` | warning | Any Windows firewall profile off |
| `bitlocker_off` | warning | System drive not encrypted |
| `updates_pending` | info | Windows updates waiting |
| `device_offline` | info | Active device silent for 24 hours |

## Privacy

| Method and path | Body | Returns |
| --- | --- | --- |
| `GET /meta` (no sign-in) | | `{ dataRegion, retention: { telemetryDays, usageMonths }, grievanceOfficer: { name, email } \| null }`, shown on the privacy notice |
| `GET /privacy/summary` | | `{ devices (with consents), retention, storageRegion, viewers: [], neverCollected }` |
| `GET /privacy/access-log?limit=50&before=<id>` | | `{ entries: [{ id, actorType, action, targetType, targetId, targetName, ip, userAgent, at }], nextBefore }` |
| `GET /privacy/export` | | JSON file download of everything held about the user |
| `DELETE /account` | `password`, `confirm: "DELETE"` | `{ ok }`; deletes the account and all data |

Retention: telemetry snapshots 90 days, usage 13 months, closed alerts 13 months. Enforced every 6 hours by the server, or by `npm run retention`.

## Instagram (professional accounts)

| Method and path | Returns |
| --- | --- |
| `GET /integrations` | `{ available: { instagram }, integrations }` |
| `POST /integrations/instagram/start` | `{ url }` to send the browser to; `503` when not configured |
| `GET /integrations/instagram/callback?code&state` | Redirects to `APP_ORIGIN/accounts?instagram=connected\|cancelled\|expired\|failed\|not_professional` |
| `GET /integrations/:id/instagram/media` | `{ media: [{ id, caption, mediaType, permalink, timestamp, likeCount, commentsCount }] }` (latest 25) |
| `DELETE /integrations/:id` | `{ ok }`; deletes the stored token |

Uses Meta's Instagram API with Instagram Login, scope `instagram_business_basic`. The OAuth `state` is single use and expires after 10 minutes. Long-lived tokens (about 60 days) are stored with AES-256-GCM. Personal accounts are rejected because Meta offers no API for them.

## Agent API

Called by the Android and Windows agents. Field names are strict: any field not listed is rejected with `400`, so an agent cannot send content Kosh never collects.

### `POST /agent/enroll` (no auth)

```json
{ "code": "ABCD2345", "platform": "android", "name": "Personal phone", "manufacturer": "Google",
  "model": "Pixel 8", "osVersion": "Android 15", "osBuild": "…", "agentVersion": "1.0.0",
  "consents": { "apps": true, "usage": true, "security": false } }
```

Returns `201 { deviceId, deviceToken, reportsTo, checkInMinutes }`. `reportsTo` is the owner's email; agents show it on the device so the person holding it knows where data goes. Errors: `403 invalid_code` (wrong, used or expired), `409 wrong_platform`.

### `GET /agent/config`

Returns `{ deviceId, paused, consents: { health, apps, usage, security }, checkInMinutes, reportsTo }`. Agents call this before every report and collect only consented categories.

### `POST /agent/telemetry`

```json
{
  "collectedAt": "2026-11-14T08:15:30Z", "agentVersion": "1.0.0", "osVersion": "…", "osBuild": "…",
  "health": {
    "batteryPercent": 78, "charging": false, "batteryHealthPercent": 92, "batteryTempC": 31.5, "batteryCycleCount": 212,
    "storage": [{ "label": "Disk C:", "totalBytes": 476000000000, "usedBytes": 447000000000 }],
    "memory": { "totalBytes": 16000000000, "availableBytes": 6700000000 },
    "cpu": { "model": "…", "loadPercent": 18 }, "uptimeSeconds": 260000, "lastBootAt": "…",
    "networkType": "wifi", "screenLockSet": true, "securityPatch": "2026-10-05"
  },
  "security": {
    "defenderEnabled": true, "realTimeProtection": true, "definitionsAgeDays": 0, "lastScanAt": "…",
    "thirdPartyAntivirus": [], "firewall": { "domain": true, "private": true, "public": true },
    "bitlocker": "off", "secureBoot": true, "tpmPresent": true, "pendingUpdates": 2, "lastUpdateInstalledAt": null
  },
  "apps": [{ "key": "com.whatsapp", "name": "WhatsApp", "publisher": null, "version": "2.24.23", "installedAt": "…",
             "updatedAt": "…", "sizeBytes": 310000000, "isSystem": false, "startsAtLogin": null,
             "permissions": ["camera", "microphone", "location", "contacts"] }],
  "usage": [{ "appKey": "com.whatsapp", "day": "2026-11-13", "foregroundSeconds": 2400, "launches": 30, "lastUsedAt": "…" }]
}
```

Only `health` (with `storage`, `memory`, `uptimeSeconds`) is required. When `apps` is present it is the full inventory: apps not listed are removed. Allowed `permissions`: `camera`, `microphone`, `location`, `contacts`, `sms`, `call_log`, `phone`, `storage`, `body_sensors`. Limits: 5,000 apps and 5,000 usage rows per report, 5 MB body.

Returns `{ accepted: true, stored, ignored, alertsOpened, alertsResolved, consents, checkInMinutes }`. Categories without consent are listed in `ignored` and not stored. A paused device gets `202 { accepted: false, paused: true }`.

### `POST /agent/unenroll`

Deletes the device and its data. Called when the person disconnects or uninstalls on the device.

## Health check

`GET /healthz` returns `{ ok: true }` when the database is reachable.
