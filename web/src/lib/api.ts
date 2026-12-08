export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields: { path: string; message: string }[] = []) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/v1${url}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const e = data.error ?? {};
    throw new ApiError(res.status, e.code ?? 'error', e.message ?? `Request failed (${res.status}).`, e.fields ?? []);
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body: unknown = {}) => request<T>('POST', url, body),
  put: <T>(url: string, body: unknown) => request<T>('PUT', url, body),
  patch: <T>(url: string, body: unknown) => request<T>('PATCH', url, body),
  del: <T>(url: string, body?: unknown) => request<T>('DELETE', url, body),
};

export type Platform = 'android' | 'windows';
export type DeviceState = 'healthy' | 'needs_attention' | 'offline' | 'paused' | 'waiting';
export interface Storage { label: string; totalBytes: number; usedBytes: number }
export interface Health {
  batteryPercent?: number | null; charging?: boolean | null; batteryHealthPercent?: number | null;
  batteryTempC?: number | null; batteryCycleCount?: number | null;
  storage: Storage[]; memory: { totalBytes: number; availableBytes: number };
  cpu?: { model?: string; loadPercent?: number }; uptimeSeconds: number; lastBootAt?: string;
  networkType?: string; screenLockSet?: boolean; securityPatch?: string;
}
export interface Security {
  defenderEnabled?: boolean | null; realTimeProtection?: boolean | null; definitionsAgeDays?: number | null;
  lastScanAt?: string | null; thirdPartyAntivirus?: string[];
  firewall?: { domain?: boolean | null; private?: boolean | null; public?: boolean | null };
  bitlocker?: 'on' | 'off' | 'unknown'; secureBoot?: boolean | null; tpmPresent?: boolean | null;
  pendingUpdates?: number | null; lastUpdateInstalledAt?: string | null;
}
export interface Device {
  id: string; name: string; platform: Platform; manufacturer: string | null; model: string | null;
  osVersion: string | null; osBuild: string | null; agentVersion: string | null;
  status: 'active' | 'paused'; state: DeviceState; enrolledAt: string; lastSeenAt: string | null;
  lastCollectedAt: string | null; health: Health | null; security: Security | null; openAlerts: number;
  consents?: Record<'health' | 'apps' | 'usage' | 'security', boolean>;
}
export interface Alert {
  id: string; deviceId: string | null; deviceName?: string | null; kind: string;
  severity: 'info' | 'warning' | 'critical'; title: string; body: string; createdAt: string; resolvedAt?: string | null;
}
export interface Integration { id: string; provider: 'instagram'; username: string | null; accountType: string | null; scopes?: string[]; connectedAt: string; tokenExpiresAt?: string | null }
export interface User { id: string; email: string; displayName: string; mfaEnabled: boolean }
export interface AppRow {
  key: string; name: string; publisher: string | null; version: string | null; installedAt: string | null;
  updatedAt: string | null; sizeBytes: number | null; isSystem: boolean; startsAtLogin: boolean | null;
  permissions: string[]; usage: { latestDaySeconds: number; last7DaysSeconds: number; lastUsedAt: string | null };
}
export interface AccessEntry { id?: number; actorType: string; action: string; targetName?: string | null; ip: string | null; userAgent: string | null; at: string }
