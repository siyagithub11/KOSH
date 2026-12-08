# Deploy Kosh on Render

This guide puts Kosh online with **Render** (app) and **Neon** (database), both in Singapore. The repository already has everything Render needs:

| File | What it does |
| --- | --- |
| `render.yaml` | Render Blueprint: one Docker web service in Singapore, health check, settings |
| `.github/workflows/ci.yml` | On every push: dependency audit, build, server and web tests, full browser test, Docker build |
| `Dockerfile` | The image Render builds and runs |

Render deploys a push only after the GitHub checks pass (`autoDeployTrigger: checksPass`), so a broken commit never goes live.

Expect about 30 minutes the first time. Render's dashboard changes its wording from time to time; if a button below is named slightly differently, look for the closest match.

## 1. Create the database on Neon

1. Sign in at console.neon.tech and create a project in **AWS Asia Pacific (Singapore)**. The region cannot be changed later.
2. Create a database named `kosh`.
3. Click **Connect**, choose database `kosh`, and copy the connection string. It ends in `?sslmode=require`; keep that.
4. For real users, use a paid plan (so the database does not suspend) and set point-in-time restore to 30 days or less, because the privacy notice promises deletion from backups within 30 days.

## 2. Create the app on Render

1. Sign in at dashboard.render.com with GitHub, and allow Render to see the Kosh repository.
2. Choose **New** > **Blueprint** and pick the Kosh repository. Render reads `render.yaml`.
3. Render asks for three values:

   | Setting | Value |
   | --- | --- |
   | `DATABASE_URL` | The Neon connection string from step 1 |
   | `GRIEVANCE_OFFICER_NAME` | The person who handles privacy complaints (DPDP Act) |
   | `GRIEVANCE_OFFICER_EMAIL` | Their email address |

   The others are already set: `NODE_ENV=production`, `DATA_REGION=Singapore`, and `APP_ENCRYPTION_KEY`, which Render generates.
4. Apply the Blueprint. It uses Render's **free** plan (see below).

### About the free plan

The free plan costs nothing but sleeps after a period without visitors (about 15 minutes) and wakes on the next request, which can take up to a minute. For Kosh that means:

- The first page load after a quiet spell is slow.
- A device check-in can wake the server; if a check-in times out while it wakes, the agent retries later. Devices may show as late or offline more often.
- The offline check and the 90-day clean-up run once about 30 seconds after each start, as well as on their usual timers, so clean-up still happens.

Good for trying Kosh and for a small beta. Before real users rely on it, change `plan: free` to `plan: starter` in `render.yaml` (or change the instance type in the Render dashboard). Neon's free plan has similar limits: the database suspends when idle and Kosh reconnects by itself.

The first build takes a few minutes. Kosh creates its database tables on first start.

## 3. Check that it works

1. Open the address Render shows, for example `https://kosh.onrender.com`.
2. Open `https://<your address>/api/v1/healthz`. It should show `{"ok":true}`.
3. Create an account, then open the privacy notice (link on the sign-up page) and confirm it shows the grievance officer and "Singapore".

If the deploy fails, open the service's **Logs**. A line starting `Invalid environment configuration` names the setting that is missing or wrong.

## 4. Back up the encryption key

In the Render service, open **Environment**, reveal `APP_ENCRYPTION_KEY`, and store it in your password manager or secrets manager. If it is lost or changed, users must set up two-step verification and Instagram again.

## 5. Add your own domain (optional)

1. In the Render service, open **Settings** > **Custom Domains** and add, for example, `app.tradeved.com`. Create the DNS record Render shows. Render issues the HTTPS certificate.
2. In **Environment**, add `APP_ORIGIN` = `https://app.tradeved.com` (no trailing path) and save. Render redeploys.

Until you set `APP_ORIGIN`, Kosh uses the `onrender.com` address that Render provides. Once a custom domain is set, use only that address: sign-in requests from the old address are refused by the CSRF check.

## 6. Connect devices

- **Android:** build the app with your address: `cd agents/android && ./gradlew bundleRelease -PKOSH_API_BASE=https://app.tradeved.com`, then sign it and publish through Google Play.
- **Windows:** `install.ps1 -Code <code> -Server https://app.tradeved.com` (see `agents/windows/README.md`).

## 7. Instagram (optional)

Add `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` and `INSTAGRAM_REDIRECT_URI` (`https://<your address>/api/v1/integrations/instagram/callback`) in **Environment**. Until Meta approves App Review, only tester accounts can connect. See `docs/DEPLOYMENT.md`, section 6.

## Everyday use

- **Update:** push to the default branch. GitHub Actions runs the checks; when they pass, Render deploys.
- **Roll back:** in the Render service, open **Events** or **Deploys** and redeploy an earlier deploy.
- **More instances:** keep one instance until rate limiting moves to Redis (`docs/DEPLOYMENT.md`, section 5).

## Problems

| You see | Cause | Fix |
| --- | --- | --- |
| Deploy fails, log says `Invalid environment configuration` | A required setting is missing or invalid | Set the setting named in the log |
| `Request blocked: unexpected origin` when signing in | You opened Kosh at a different address from `APP_ORIGIN` | Use the address in `APP_ORIGIN`, or change it |
| Log shows a database connection error | Wrong `DATABASE_URL`, or `?sslmode=require` missing | Copy the string again from Neon |
| Render never deploys after a push | A GitHub check failed | Open the repository's **Actions** tab and fix the failing step |

Before inviting the public, finish the launch checklists in `docs/FEATURES.md` and `docs/DEPLOYMENT.md` (legal review, penetration test, signed agents).
