# Deployment guide

For a step-by-step setup on Render, see [DEPLOY-RENDER.md](DEPLOY-RENDER.md). This page covers any host.

Kosh deploys as one container (API plus dashboard) in front of a PostgreSQL 15+ database. The chosen database is **Neon**. Neon has no India region (checked 14 November 2026; its regions page was last updated 14 October 2026), so use **AWS Asia Pacific (Singapore)**, `aws-ap-southeast-1`, and run the API container in Singapore too (for example AWS ap-southeast-1) to keep latency low.

## Architecture

```
Browser ──HTTPS──▶ TLS proxy / load balancer ──▶ kosh container :4000 ──▶ PostgreSQL (managed, encrypted)
Agents  ──HTTPS──▶            (same host)          (API + dashboard)
```

## 1. Database (Neon)

- Create the project in `aws-ap-southeast-1` (Singapore). The region is fixed at creation.
- Use a paid plan for production so the compute does not suspend under the free plan's limits, and set point-in-time restore to 30 days or less (the privacy notice promises deletion from backups within 30 days).
- Create a separate database or branch named with a `_test` suffix for tests. The server tests refuse to run against any database whose name does not end in `_test`, because they erase it.
- Set `DATA_REGION=Singapore`. The Privacy center and privacy notice show this to users. In production the server refuses to start without it, so a wrong default can never reach users.
- Connection strings: the direct one is fine for one or two containers. With more, use the pooled string (host contains `-pooler`); Kosh uses no session-level features, so transaction pooling works. Migrations run through the same string at start-up.
- Kosh closes idle connections after 10 seconds and recovers if Neon closes one first, so scale-to-zero does not crash the server (covered by `database.test.ts`).

**Data residency.** The DPDP Act does not require storing personal data in India except for categories the government notifies, so Singapore is allowed today. But storing data abroad must be stated in the privacy notice, and a future notification could restrict transfers. If you need data in India later, move to a provider with a Mumbai region (for example AWS RDS or Azure Database for PostgreSQL) using `pg_dump` and `pg_restore`.

## 1a. Other PostgreSQL hosts

- Use a managed PostgreSQL 15 or 16 with encryption at rest, automated backups, point-in-time recovery, and backups kept 30 days or less (the privacy notice promises deletion from backups within 30 days).
- Create a `kosh` user that owns only the `kosh` database. Require TLS: add `?sslmode=require` to `DATABASE_URL`.
- Migrations run automatically when the server starts. To run them separately: `DATABASE_URL=… npm run migrate -w server`.

## 2. Secrets

| Variable | Notes |
| --- | --- |
| `APP_ENCRYPTION_KEY` | 32 random bytes, base64. Store in a secrets manager. Rotating it makes stored MFA secrets and Instagram tokens unreadable, so users would need to set them up again. |
| `DATABASE_URL` | From the secrets manager |
| `INSTAGRAM_APP_SECRET` | From the Meta app dashboard |

Also required in production (not secret): `DATA_REGION`, `GRIEVANCE_OFFICER_NAME` and `GRIEVANCE_OFFICER_EMAIL`. The privacy notice shows the grievance officer, as the DPDP Act requires; the server will not start with `NODE_ENV=production` until all three are set.

Never put secrets in the image, the repository or logs. `.env` is git-ignored.

## 3. Build and run

```sh
docker build -t kosh:0.1.2 .
docker run -d --name kosh -p 4000:4000 \
  -e DATABASE_URL=… -e APP_ENCRYPTION_KEY=… -e APP_ORIGIN=https://app.example.in \
  -e DATA_REGION=Singapore -e GRIEVANCE_OFFICER_NAME=… -e GRIEVANCE_OFFICER_EMAIL=… \
  kosh:0.1.2
```

Or locally: `cp .env.example .env`, set `POSTGRES_PASSWORD`, `APP_ENCRYPTION_KEY`, `DATA_REGION`, `GRIEVANCE_OFFICER_NAME` and `GRIEVANCE_OFFICER_EMAIL`, then `docker compose up --build`.

The container runs as a non-root user, sets `NODE_ENV=production` (secure cookies, trusted proxy headers) and exposes a health check at `/api/v1/healthz` (the Docker `HEALTHCHECK` follows `PORT` if you change it).

## 4. TLS and proxy

- Terminate TLS at the load balancer or a reverse proxy (Caddy, nginx). Redirect HTTP to HTTPS and send `Strict-Transport-Security: max-age=31536000`.
- Pass `X-Forwarded-For` so rate limiting and the access log see real client addresses.
- Set `APP_ORIGIN` to the exact public origin, for example `https://app.example.in`. The CSRF check compares against it. It is required in production; on Render it defaults to the service's `RENDER_EXTERNAL_URL`.
- Empty settings (`FOO=` in `.env`, or blank values in docker-compose) count as not set.
- Optionally add a Content Security Policy at the proxy: `default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'`.

## 5. Scaling and jobs

- The API is stateless; run two or more containers behind the load balancer.
- Rate-limit counters are kept in memory per container. With several containers, move them to Redis (`@fastify/rate-limit` supports a Redis store) or enforce limits at the load balancer.
- Each container runs the offline check every 10 minutes and the retention job every 6 hours. Both are safe to run concurrently. For many containers, run `npm run retention -w server` from one scheduled job instead.

## 6. Instagram setup

1. Create an app at developers.facebook.com and add the Instagram product, "API setup with Instagram login".
2. Register the redirect URI `https://app.example.in/api/v1/integrations/instagram/callback`.
3. Set `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_REDIRECT_URI`.
4. While in development mode, only Instagram accounts added as testers in the app can connect.
5. For public use: complete Business Verification and App Review for Advanced Access to `instagram_business_basic`, with a screencast of the connect flow and the Accounts page.

## 7. Agents

- **Android:** build a release with `./gradlew bundleRelease -PKOSH_API_BASE=https://app.example.in`, sign with your upload key, and publish through Google Play. Complete the Play Console permissions declarations (`QUERY_ALL_PACKAGES`, Usage Access) and the data safety form. Distributing outside Play triggers Android's restricted-settings warnings for Usage Access.
- **Windows:** `dotnet publish -c Release` on Windows, sign `kosh-agent.exe` with your code-signing certificate, and distribute with `install.ps1` until the signed installer is built.

## 8. Monitoring

- Alert on: health check failures, 5xx rate, database CPU and storage, and failed migrations at start-up.
- Logs are JSON (pino). They contain request metadata but no telemetry bodies, tokens or passwords. Keep them 30 days.

## Security checklist before launch

- [ ] HTTPS everywhere, HSTS on, HTTP redirects to HTTPS
- [ ] `NODE_ENV=production`, correct `APP_ORIGIN`
- [ ] Database not reachable from the internet; TLS required
- [ ] Secrets in a secrets manager; encryption key backed up offline
- [ ] Backups tested by restoring once
- [ ] Rate limiting effective across containers
- [ ] Dependency audit (`npm audit`) clean or triaged
- [ ] Third-party penetration test done and findings fixed
- [ ] Breach response plan: notify the Data Protection Board and affected users as DPDP Rules require
- [ ] Privacy notice reviewed by counsel; grievance officer named
