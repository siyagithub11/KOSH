import { z } from 'zod';

/** Data categories a device owner can consent to. 'health' is required while a device is enrolled. */
export const CATEGORIES = ['health', 'apps', 'usage', 'security'] as const;
export type Category = (typeof CATEGORIES)[number];
export const OPTIONAL_CATEGORIES: Category[] = ['apps', 'usage', 'security'];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const pct = z.number().min(0).max(100);
const bytes = z.number().int().nonnegative();

export const healthSchema = z.object({
  batteryPercent: pct.nullable().optional(),
  charging: z.boolean().nullable().optional(),
  batteryHealthPercent: pct.nullable().optional(),
  batteryTempC: z.number().min(-40).max(120).nullable().optional(),
  batteryCycleCount: z.number().int().nonnegative().nullable().optional(),
  storage: z.array(z.object({ label: z.string().min(1).max(64), totalBytes: bytes, usedBytes: bytes })).min(1).max(32),
  memory: z.object({ totalBytes: bytes, availableBytes: bytes }),
  cpu: z.object({ model: z.string().max(200).optional(), loadPercent: pct.optional() }).optional(),
  uptimeSeconds: z.number().int().nonnegative(),
  lastBootAt: z.string().datetime({ offset: true }).optional(),
  networkType: z.enum(['wifi', 'cellular', 'ethernet', 'none', 'other']).optional(),
  screenLockSet: z.boolean().optional(),
  securityPatch: isoDate.optional(),
}).strict();

export const securitySchema = z.object({
  defenderEnabled: z.boolean().nullable().optional(),
  realTimeProtection: z.boolean().nullable().optional(),
  definitionsAgeDays: z.number().min(0).nullable().optional(),
  lastScanAt: z.string().datetime({ offset: true }).nullable().optional(),
  thirdPartyAntivirus: z.array(z.string().max(200)).max(10).optional(),
  firewall: z.object({
    domain: z.boolean().nullable().optional(),
    private: z.boolean().nullable().optional(),
    public: z.boolean().nullable().optional(),
  }).optional(),
  bitlocker: z.enum(['on', 'off', 'unknown']).optional(),
  secureBoot: z.boolean().nullable().optional(),
  tpmPresent: z.boolean().nullable().optional(),
  pendingUpdates: z.number().int().nonnegative().nullable().optional(),
  lastUpdateInstalledAt: z.string().datetime({ offset: true }).nullable().optional(),
}).strict();

export const appSchema = z.object({
  key: z.string().min(1).max(300),
  name: z.string().min(1).max(300),
  publisher: z.string().max(300).nullable().optional(),
  version: z.string().max(100).nullable().optional(),
  installedAt: z.string().datetime({ offset: true }).nullable().optional(),
  updatedAt: z.string().datetime({ offset: true }).nullable().optional(),
  sizeBytes: bytes.nullable().optional(),
  isSystem: z.boolean().optional(),
  startsAtLogin: z.boolean().nullable().optional(),
  permissions: z.array(z.enum(['camera', 'microphone', 'location', 'contacts', 'sms', 'call_log', 'phone', 'storage', 'body_sensors'])).max(20).optional(),
}).strict();

export const usageSchema = z.object({
  appKey: z.string().min(1).max(300),
  day: isoDate,
  foregroundSeconds: z.number().int().min(0).max(86400),
  launches: z.number().int().nonnegative().optional(),
  lastUsedAt: z.string().datetime({ offset: true }).nullable().optional(),
}).strict();

export const telemetrySchema = z.object({
  collectedAt: z.string().datetime({ offset: true }),
  agentVersion: z.string().max(40),
  osVersion: z.string().max(100).optional(),
  osBuild: z.string().max(100).optional(),
  health: healthSchema,
  security: securitySchema.optional(),
  /** When present, the full current inventory: apps not listed are treated as uninstalled. */
  apps: z.array(appSchema).max(5000).optional(),
  usage: z.array(usageSchema).max(5000).optional(),
}).strict();

export type Health = z.infer<typeof healthSchema>;
export type Security = z.infer<typeof securitySchema>;
export type Telemetry = z.infer<typeof telemetrySchema>;

export const enrollSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{8}$/, 'Enter the 8-character code from the dashboard'),
  platform: z.enum(['android', 'windows']),
  name: z.string().trim().min(1).max(80),
  manufacturer: z.string().max(100).optional(),
  model: z.string().max(100).optional(),
  osVersion: z.string().max(100).optional(),
  osBuild: z.string().max(100).optional(),
  agentVersion: z.string().max(40),
  consents: z.object({ apps: z.boolean(), usage: z.boolean(), security: z.boolean() }),
}).strict();
