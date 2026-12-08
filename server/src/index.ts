import { existsSync } from 'node:fs';
import { loadConfig } from './config.js';
import { createPool } from './lib/db.js';
import { buildApp } from './app.js';
import { migrate } from './migrate.js';
import { runOfflineCheck, runRetention } from './jobs/maintenance.js';

// Read server/.env automatically. Variables already set in the environment take priority.
if (existsSync('.env')) process.loadEnvFile('.env');

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
await migrate(config.DATABASE_URL, (m) => console.log(m));
const app = await buildApp({ config, db });

// Background maintenance in-process. For several instances, run `npm run retention` from one scheduler instead.
const offlineTimer = setInterval(() => runOfflineCheck(db).catch((e) => app.log.error(e)), 10 * 60_000);
const retentionTimer = setInterval(() => runRetention(db).catch((e) => app.log.error(e)), 6 * 3_600_000);
// Also run both once shortly after start: on hosts that put idle servers to sleep (Render's free plan),
// the process may never stay up for 6 hours, and retention must still happen.
const startupJobs = setTimeout(() => {
  runOfflineCheck(db).catch((e) => app.log.error(e));
  runRetention(db).catch((e) => app.log.error(e));
}, 30_000);

const shutdown = async () => {
  clearInterval(offlineTimer);
  clearInterval(retentionTimer);
  clearTimeout(startupJobs);
  await app.close();
  await db.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: config.PORT, host: config.HOST });
