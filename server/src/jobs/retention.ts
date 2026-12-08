import { existsSync } from 'node:fs';
import { createPool } from '../lib/db.js';
import { runOfflineCheck, runRetention } from './maintenance.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is not set'); process.exit(1); }
const db = createPool(url);
const removed = await runRetention(db);
const offline = await runOfflineCheck(db);
console.log(JSON.stringify({ removed, offlineAlertsOpened: offline }));
await db.end();
