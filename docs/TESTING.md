# Test report

Last run on 7 December 2026 (version 0.1.2), Node.js 22.23, PostgreSQL 16, Chromium (Playwright build 1243), .NET SDK 8.0.134, Android SDK platform 35 with build-tools 34.0.0, Gradle 8.14.3. Every suite passed.

| Suite | Tests | Result | What it covers |
| --- | --- | --- | --- |
| Server unit (`unit.test.ts`) | 19 | Pass | Encryption round-trip and tamper detection, enrollment code alphabet, every alert rule, strict telemetry contract, device state, production config refuses a missing data region, grievance officer or origin; empty settings count as unset; origin taken from Render and normalized |
| Server API (`api.test.ts`) | 17 | Pass | Sign-up, sign-in, MFA, sessions, CSRF, enrollment (single use, expiry, platform), consent enforcement and deletion, pause, removal, account isolation, access log immutability, export, account deletion, retention, offline alerts, dismiss |
| Server Instagram (`instagram.test.ts`) | 5 | Pass | Not-configured state, OAuth flow with encrypted token, forged and reused state, rejected code, cancel, personal-account refusal (simulated Meta) |
| Server agent contract (`contract.test.ts`) | 6 | Pass | Android and Windows sample payloads accepted by the strict schemas and by the live API |
| Server static files (`static.test.ts`) | 4 | Pass | Dashboard routes, asset caching, path traversal attempts blocked, API 404s stay JSON |
| Server rate limit (`ratelimit.test.ts`) | 1 | Pass | 4th sign-in attempt in the window gets 429 |
| Server database (`database.test.ts`) | 3 | Pass | Pool survives the database closing an idle connection (as Neon does on scale-to-zero); test-database guard; configured data region and grievance officer shown publicly |
| Web (`format.test.ts`, `components.test.tsx`) | 12 | Pass | Formatting, status chips, accessible switches, route guards (signed out, MFA pending), empty overview, sign-up field errors |
| Android agent (`AgentContractTest.kt`, Robolectric, Android 15) | 3 | Pass | Real `Collector` report matches the server's strict contract; categories without consent are left out; real `ApiClient` enrolls with a dashboard code, sends a report the server accepts, unenrolls, and the token is then refused |
| Windows agent API client (run against the server) | 1 run | Pass | Real `ApiClient`: enroll, config, telemetry accepted (opened storage and BitLocker alerts), unenroll, token refused with 401 |
| Builds | | Pass | Android `assembleDebug` and minified `assembleRelease` with no warnings; Windows `dotnet publish` with 0 warnings and 0 errors; Docker image built |
| Docker image | 14 checks | Pass | Container starts as user `node`, health check reports healthy, and the full end-to-end browser test passes against it |
| Render-like run | 14 checks | Pass | Container with `PORT=10000`, origin from `RENDER_EXTERNAL_URL` only and blank Instagram settings: healthy, full browser test passes |
| CI workflow steps | | Pass | Every step of `.github/workflows/ci.yml` run locally in order on a fresh clone; `render.yaml` validated against Render's Blueprint schema |
| End-to-end browser (`e2e/e2e.mjs`) | 14 checks | Pass | Full product on the production build, below |

**Total: 70 automated tests, the Windows API-client run, and 14 end-to-end checks (run against both the Node build and the Docker image).**

Tests ran against local PostgreSQL 16, not against Neon itself, because this environment cannot reach Neon. Kosh uses only standard PostgreSQL features and the `citext` and `pgcrypto` extensions, which Neon supports. Run the server tests once against a Neon `kosh_test` database to confirm.

## End-to-end checks

The script drives Chromium against the production build served by the API, and plays the agents' part over the real agent API.

1. Sign-up shows a field error for a short password
2. Sign-up lands on Add device
3. Android agent enrolls with a code read from the dashboard; a wrong-platform attempt is refused
4. Android report stored: health, apps, usage
5. Windows report opens storage, BitLocker and update alerts
6. Overview shows both devices, state chips and alerts
7. Windows detail shows health, security and apps
8. Android apps list sensitive permissions; system apps hidden; usage chart renders
9. Turning off Installed apps deletes them, and the agent's config reflects it
10. Privacy center shows consents and the access log; export downloads all data
11. MFA: enable, sign out, wrong code refused, right code signs in
12. Phone width (390 px): no sideways scrolling on overview and privacy center
13. Removing a device revokes its token immediately
14. No JavaScript errors in the browser console

Screenshots from the run are written to `e2e/shots/`.

## Security checks

- `npm audit`: **0 known vulnerabilities** in all dependencies, production and development (re-checked 7 December 2026), after the upgrades (zod 4.6.7, react-router-dom 7.18.5, vitest 4.1.12, and replacing `@fastify/static` with an in-house file server covered by `static.test.ts`).
- All dependencies were resolved with `npm install --before=2026-10-31`, so no package version is less than two weeks old.
- Covered by tests: password hashing, encrypted secrets, CSRF origin checks, rate limiting, cross-account isolation, strict input schemas, token revocation, path traversal.
- Not done: third-party penetration test (required before launch).

## Bugs found and fixed during testing

| Found by | Problem | Fix |
| --- | --- | --- |
| API tests | Rate limiter blocked legitimate test sign-ups; 429 had a generic message | Limit made configurable; clear `rate_limited` message |
| E2E screenshots | Mobile navigation stacked beside the logo | Bottom tab bar, as in the approved design |
| E2E screenshots | "Windows · Windows 11 Pro" repeated the platform | `osLabel` removes the duplicate |
| Design review | Sample data used a real city name | Neutral device labels |
| Dependency audit | 6 advisories in production dependencies, 3 in tooling | Upgraded or replaced, re-tested |
| Review, 0.1.2 | Privacy notice showed a placeholder instead of a grievance officer | `GRIEVANCE_OFFICER_NAME` and `GRIEVANCE_OFFICER_EMAIL`, shown on the notice; required in production |
| Review, 0.1.2 | `DATA_REGION` defaulted to India while the database is in Singapore, so users could be told the wrong country | No default in production; the server refuses to start without it |
| Android build, 0.1.2 | Debug builds could never reach the development server: the manifest forbids plain HTTP, and Android 9+ enforces it | Debug-only network security config allows HTTP to `10.0.2.2` alone; release stays HTTPS-only |
| Android build, 0.1.2 | Deprecated usage-event constants | Replaced with `ACTIVITY_RESUMED` and `ACTIVITY_PAUSED` (same values, so Android 8 still works) |
| Android build, 0.1.2 | No Gradle wrapper, so the project could not be built without Android Studio | Gradle 8.14.3 wrapper added, with the distribution checksum pinned |
| Docker run, 0.1.2 | Health check always used port 4000, so a container with a different `PORT` reported unhealthy | Health check follows `PORT` |
| Deploy prep, 0.1.2 | `docker compose up` stopped at start-up when Instagram was not configured: compose passes an empty redirect URI, which failed URL validation | Empty settings count as not set |
| Deploy prep, 0.1.2 | On hosts that sleep when idle (Render free plan) the 6-hourly clean-up might never run | Offline check and clean-up also run 30 seconds after each start (checked: offline alerts appear after a restart) |
| Deploy prep, 0.1.2 | In production `APP_ORIGIN` silently defaulted to `http://localhost:5173`, so every sign-in would be refused | Required in production; Render's address is used when it is not set; trailing slashes removed |
| Dependency audit, 0.1.2 | `ws` advisory in `jsdom` (test tooling only) | Updated; 0 known vulnerabilities |

## Not tested here

| Area | Why | What to do |
| --- | --- | --- |
| Android agent on emulators and phones | No hardware virtualization on the build machine | Test plan in `agents/android/README.md` |
| Windows agent collectors on Windows | Linux build machine: WMI and registry need Windows | Test plan in `agents/windows/README.md` |
| Instagram against live Meta | Needs your Meta app and App Review | Test with a tester account in development mode |
| `docker compose` | Image built and tested on its own, not through compose | `docker compose up --build` once on your host |
| Neon | This environment cannot reach Neon | `TEST_DATABASE_URL=<Neon kosh_test string> npm test` in `server/` |
| Load and performance | Out of scope for this session | Load-test agent check-ins before launch |
| Screen readers | Only automated accessibility checks were run | Test with NVDA and TalkBack |
