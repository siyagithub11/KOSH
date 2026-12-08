# Feature status

Status as of 7 December 2026, version 0.1.2. "Done" means implemented and covered by automated tests that pass. Anything not tested is listed under pending, even if code exists.

## Done and tested

| ID | Feature | Where | Evidence |
| --- | --- | --- | --- |
| F1 | Sign-up with privacy-notice acceptance, sign-in, sign-out, 12-character minimum password, argon2id hashing | server, web | `api.test.ts`, E2E |
| F1 | Two-step verification (TOTP): set up with QR code, required at sign-in, turn off with password and code | server, web | `api.test.ts`, E2E |
| F1 | Session list, sign out other sessions, password change signs out other sessions | server, web | `api.test.ts` |
| F1 | Enrollment codes: 8 characters, single use, 15 minutes, tied to platform | server, web | `api.test.ts`, E2E |
| F2/F3 | Device health storage and display (battery, storage, memory, CPU, OS, uptime, network, screen lock, patch level) | server, web | `api.test.ts`, E2E |
| F4 | Installed apps with size, version, install date, and Android sensitive-permission access | server, web | `api.test.ts`, E2E |
| F5 | App usage per day, 7-day chart, per-app latest-day time | server, web | `api.test.ts`, E2E |
| F6 | Windows security status (Defender, other antivirus, firewall, BitLocker, Secure Boot, TPM, updates) | server, web | E2E |
| F7 | Instagram professional account: connect, recent posts with likes and comments, disconnect | server, web | `instagram.test.ts` (simulated Meta) |
| F10 | Alerts: 8 rules plus offline detection, auto-resolve, dismiss | server, web | `unit.test.ts`, `api.test.ts` |
| F12 | Privacy center: per-device consent overview, export everything, delete account | server, web | `api.test.ts`, E2E |
| F12 | Consent changes from the dashboard; turning off deletes collected data; history kept | server, web | `api.test.ts`, E2E |
| F13 | Access log of every read, cannot be edited, paged, per device and full | server, web | `api.test.ts`, E2E |
| | Pause and resume collection; remove device revokes its token at once | server, web | `api.test.ts`, E2E |
| | Server-side consent enforcement and strict telemetry contract | server | `api.test.ts`, `contract.test.ts` |
| | Isolation: one account can never read or change another's device | server | `api.test.ts` |
| | CSRF origin checks, rate limiting, security headers, path-traversal-safe file serving | server | `api.test.ts`, `ratelimit.test.ts`, `static.test.ts` |
| | Production start-up refuses a missing data region or grievance officer; privacy notice shows the configured grievance officer | server, web | `unit.test.ts`, `database.test.ts` |
| | Retention job (90 days telemetry, 13 months usage) | server | `api.test.ts` |
| | Responsive dashboard with bottom tabs on phones, dark mode, keyboard and screen-reader basics | web | `components.test.tsx`, E2E at 390 px |

## Written, not yet verified on real devices

| Item | What exists | What is missing |
| --- | --- | --- |
| Android agent | Kotlin app: code entry, consent screen, Keystore-encrypted token, health, apps, permissions and usage collection, 15-minute WorkManager check-ins, ongoing notification, disconnect. **Compiles** (debug and minified release, no warnings). **Robolectric tests on Android 15** run the real collector and API client: report matches the server contract, consent is respected, enroll, report and unenroll work against a real server | Not yet run on an emulator or a phone. Needs testing on Android 8 to 15 devices (Samsung and Xiaomi included). |
| Windows agent | .NET 8 service and CLI: enrollment with consent prompts, DPAPI-protected token, WMI health and security collection, registry software inventory, install and uninstall scripts. **Compiles** (`kosh-agent.exe`, 0 warnings). Its API client enrolled, reported and unenrolled against a real server | The WMI and registry collectors only run on Windows: needs testing on Windows 10 and 11, and code signing. |
| Instagram | Full OAuth and media code, matching Meta's published API | Never called against live Meta servers |
| Docker deployment | `Dockerfile`, `docker-compose.yml`. **Image built and run**: health check healthy, runs as non-root, full browser test passed against the container | `docker compose` itself not run here; run it once on your host |

## Pending (planned, not built)

| ID | Feature | Phase |
| --- | --- | --- |
| F5 | App usage time on Windows: needs a per-user tray app, because a service cannot see foreground windows | 1 |
| | Windows tray app showing that Kosh is running and what it shares | 1 |
| | Signed Windows installer (MSIX or WiX) | 1 |
| F8 | Facebook Page analytics | 1 |
| F9 | Import of Meta, WhatsApp and Snapchat data exports | 2 |
| F11 | Weekly report by email (needs an email provider) | 2 |
| F15 | Owner actions on own device: ring, locate, lock | 2 |
| | Hindi interface | 2 |
| | Email verification and password reset by email (needs an email provider) | 1 |
| | Device certificates (mutual TLS) instead of bearer tokens | 2 |
| F16 | Separate Family app for a child's device, with verifiable parental consent | 3 |
| F14 | WhatsApp Business and Instagram DM inbox for business accounts | 4 |
| | Work app: Android Enterprise and Windows organization enrollment | 4 |

## Restricted (not possible, or deliberately excluded)

| Request | Why |
| --- | --- |
| Reading personal WhatsApp, Instagram, Messenger or Snapchat chats | No official API exists; the only routes would bypass encryption or app security |
| Personal Instagram accounts | Meta shut down the Basic Display API on 4 December 2024 |
| Facebook personal profile data beyond name and email | Every other permission needs App Review and is rarely granted |
| Snapchat data beyond display name and Bitmoji | Login Kit offers nothing more |
| Reading notification contents or screen contents | Excluded: this is how stalkerware works, and Google Play restricts it |
| One adult seeing another adult's device | Banned by Google Play's stalkerware policy even with permission; decided in the PRD (D1) |
| Hidden agent, icon hiding, blocking uninstall | Excluded by design and by store policy |

## Needs your action before launch

- [ ] Meta developer app with the Instagram product, Business Verification and App Review (Advanced Access) for `instagram_business_basic`
- [ ] Google Play developer account, Play Console declarations for `QUERY_ALL_PACKAGES` and Usage Access, data safety form
- [ ] Code-signing certificate for the Windows agent
- [ ] Legal review of the privacy notice; name a grievance officer and set `GRIEVANCE_OFFICER_NAME` and `GRIEVANCE_OFFICER_EMAIL` (production refuses to start without them)
- [ ] Create the Neon project in Singapore; choose an app host in Singapore and an email provider
- [ ] Ask counsel to confirm the privacy notice wording on storing data in Singapore
- [ ] Penetration test before public launch
- [ ] Product name check (Kosh is a working name)

## Development checklist

- [x] PRD with verified platform research
- [x] Design direction approved
- [x] Database schema and migrations
- [x] Authentication, MFA, sessions, rate limiting, CSRF protection
- [x] Enrollment, agent API, consent enforcement
- [x] Alerts engine and maintenance jobs
- [x] Privacy center: access log, export, deletion
- [x] Instagram integration (simulated tests)
- [x] Web dashboard, 12 screens, responsive and dark mode
- [x] Server tests (55), web tests (12), Android agent tests (3), end-to-end browser test (14 checks)
- [x] Render Blueprint, GitHub Actions CI and deployment guide
- [x] Neon support: resilient connection pool, configurable data region, test-database guard
- [x] Dependency audit: 0 known vulnerabilities
- [x] Android agent source
- [x] Windows agent source and install scripts
- [x] Agent contract tests
- [x] Documentation
- [x] Compile both agents
- [x] Agent API clients tested against a real server
- [x] Docker image built and tested
- [ ] Device-test both agents (Android phones, Windows 10 and 11 PCs)
- [ ] Windows tray app and installer
- [ ] Facebook Page analytics
- [ ] Email provider: verification, password reset, weekly report
- [ ] Data export importer
