# Kosh

Kosh is a consent-first dashboard where people see the health, security and app activity of their own Android phones and Windows PCs, plus their Instagram professional accounts. Only the person who adds a device can see its data, every access is logged, and every optional category can be switched off, which also deletes what was collected.

Kosh is not monitoring software for watching other people. Personal accounts cannot share device data with other adults, agents are always visible on the device, and no part of Kosh reads messages, notifications, screens, keystrokes or another app's storage.

| Folder | What it is | Status |
| --- | --- | --- |
| `server/` | API: Node.js 22, TypeScript, Fastify, PostgreSQL | Built and tested |
| `web/` | Dashboard: React 18, Vite, TypeScript | Built and tested |
| `agents/android/` | Android agent: Kotlin, Jetpack Compose, WorkManager | Compiled and tested on Android 15 (Robolectric); not yet on phones |
| `agents/windows/` | Windows agent: .NET 8 Windows service | Compiled; API client tested; not yet run on Windows |
| `agents/contract/` | Sample agent payloads, validated by server tests | Tested |
| `e2e/` | Browser test of the full product | Passing |
| `docs/` | API, design, deployment, test report, feature status | |

Start with [docs/FEATURES.md](docs/FEATURES.md) for what is complete, pending and restricted.

## Run it locally

You need Node.js 20+ and a PostgreSQL 15+ database. These steps use [Neon](https://neon.com); a local PostgreSQL works the same way.

**1. Create the database on Neon**

1. Sign in at console.neon.tech and create a project. Choose **AWS Asia Pacific (Singapore)**, the closest region to India. The region cannot be changed later.
2. In the project, open **Databases** and create two databases: `kosh` and `kosh_test`.
3. Click **Connect**, pick database `kosh`, and copy the connection string. It ends in `?sslmode=require`; keep that.

For development, use the direct connection string. For production with many server instances, use the pooled one (host contains `-pooler`).

**2. Configure**

```sh
cp .env.example server/.env
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

In `server/.env`, set `DATABASE_URL` to the Neon connection string, `APP_ENCRYPTION_KEY` to the generated value, and leave `DATA_REGION=Singapore`. For production also set `NODE_ENV=production`, `GRIEVANCE_OFFICER_NAME` and `GRIEVANCE_OFFICER_EMAIL`: the server will not start in production without them.

**3. Install and start**

```sh
npm install
# terminal 1: API on :4000, reads server/.env and creates the tables on first start
cd server && npm run dev
# terminal 2: dashboard on http://localhost:5173
npm run dev:web
```

The same commands work in Windows PowerShell; the server reads `server/.env` by itself.

Open http://localhost:5173, create an account, then choose **Add device** to get an enrollment code.

**4. Add a device**

- **Android:** open `agents/android` in Android Studio (Ladybug or newer) and run it on an emulator. Debug builds talk to `http://10.0.2.2:4000`, which is your computer from inside the emulator. See [agents/android/README.md](agents/android/README.md).
- **Windows:** on a Windows PC with the .NET 8 SDK, see [agents/windows/README.md](agents/windows/README.md).

## Tests

```sh
# server: 55 tests. They ERASE the test database, so point them at kosh_test, never at kosh.
cd server && TEST_DATABASE_URL='<your kosh_test connection string>' npm test
# web: 12 tests
npm test -w web
# full browser test against a running production build
npm run build && (cd server && WEB_DIST_DIR=../web/dist APP_ORIGIN=http://127.0.0.1:4000 npm start) &
cd e2e && npm install && npx playwright install chromium && npm test
# Android agent: 3 tests (see agents/android/README.md to include the live-server test)
cd agents/android && ./gradlew testDebugUnitTest
```

Results from the last run are in [docs/TESTING.md](docs/TESTING.md).

## Documentation

- [docs/FEATURES.md](docs/FEATURES.md): completed, pending and restricted features, and the development checklist
- [docs/API.md](docs/API.md): every endpoint, for the dashboard and for agents
- [docs/DESIGN.md](docs/DESIGN.md): design system and screen inventory
- [docs/DEPLOY-RENDER.md](docs/DEPLOY-RENDER.md): step-by-step deployment on Render and Neon
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): production setup, security checklist, external approvals
- [docs/TESTING.md](docs/TESTING.md): test report
- Product requirements (PRD) and design canvas: the Claude artifacts this project was built from
