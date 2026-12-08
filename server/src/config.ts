import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  HOST: z.string().default('127.0.0.1'),
  DATABASE_URL: z.string().url(),
  // 32 bytes, base64. Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  APP_ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'APP_ENCRYPTION_KEY must be 32 bytes, base64'),
  // Public origin of the web dashboard, used for CSRF origin checks and OAuth redirects.
  // Required in production, unless the host provides RENDER_EXTERNAL_URL (Render does).
  APP_ORIGIN: z.string().url().optional(),
  RENDER_EXTERNAL_URL: z.string().url().optional(),
  // Max sign-in, sign-up and MFA attempts per IP per 15 minutes.
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(24 * 14),
  WEB_DIST_DIR: z.string().optional(),
  // Where the database physically stores data. Shown to users in the Privacy center and privacy notice.
  // Required in production, so a wrong default can never be shown to users.
  DATA_REGION: z.string().min(2).max(60).optional(),
  // Grievance officer named in the privacy notice (DPDP Act). Required in production.
  GRIEVANCE_OFFICER_NAME: z.string().trim().min(2).max(100).optional(),
  GRIEVANCE_OFFICER_EMAIL: z.string().trim().email().optional(),
  INSTAGRAM_APP_ID: z.string().optional(),
  INSTAGRAM_APP_SECRET: z.string().optional(),
  INSTAGRAM_REDIRECT_URI: z.string().url().optional(),
});

const checked = schema
  .superRefine((c, ctx) => {
    if (c.NODE_ENV !== 'production') return;
    if (!c.APP_ORIGIN && !c.RENDER_EXTERNAL_URL) {
      ctx.addIssue({ code: 'custom', path: ['APP_ORIGIN'], message: 'is required when NODE_ENV=production' });
    }
    for (const key of ['DATA_REGION', 'GRIEVANCE_OFFICER_NAME', 'GRIEVANCE_OFFICER_EMAIL'] as const) {
      if (!c[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'is required when NODE_ENV=production' });
    }
  })
  .transform((c) => ({
    ...c,
    // Keep only scheme, host and port, so a trailing slash cannot break redirects or the CSRF check.
    APP_ORIGIN: new URL(c.APP_ORIGIN ?? c.RENDER_EXTERNAL_URL ?? 'http://localhost:5173').origin,
    DATA_REGION: c.DATA_REGION ?? 'Not configured',
  }));

export type Config = z.output<typeof checked>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // An empty value (FOO= in .env, or ${FOO:-} in docker-compose) means "not set".
  const present = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v.trim() !== ''));
  const parsed = checked.safeParse(present);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

export function instagramConfigured(c: Config): boolean {
  return Boolean(c.INSTAGRAM_APP_ID && c.INSTAGRAM_APP_SECRET && c.INSTAGRAM_REDIRECT_URI);
}
