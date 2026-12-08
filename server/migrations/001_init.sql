-- Kosh initial schema. PostgreSQL 15+.
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           citext NOT NULL UNIQUE,
  password_hash   text NOT NULL,
  display_name    text NOT NULL,
  mfa_secret_enc  text,               -- AES-256-GCM, see lib/crypto.ts
  mfa_enabled     boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   bytea NOT NULL UNIQUE,  -- sha256 of the opaque cookie token
  mfa_passed   boolean NOT NULL,
  ip           inet,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE enrollment_codes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   bytea NOT NULL UNIQUE,
  platform    text NOT NULL CHECK (platform IN ('android', 'windows')),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE devices (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name           text NOT NULL,
  platform       text NOT NULL CHECK (platform IN ('android', 'windows')),
  manufacturer   text,
  model          text,
  os_version     text,
  os_build       text,
  agent_version  text,
  token_hash     bytea NOT NULL UNIQUE,
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_seen_at   timestamptz
);
CREATE INDEX devices_user_idx ON devices(user_id);

-- Consent per data category per device. 'health' is required while enrolled.
CREATE TABLE device_consents (
  device_id   uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  category    text NOT NULL CHECK (category IN ('health', 'apps', 'usage', 'security')),
  enabled     boolean NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (device_id, category)
);

-- Append-only history of every consent decision (DPDP evidence of consent).
CREATE TABLE consent_events (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id   uuid REFERENCES devices(id) ON DELETE SET NULL,
  category    text NOT NULL,
  enabled     boolean NOT NULL,
  source      text NOT NULL CHECK (source IN ('enrollment', 'dashboard', 'device')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE telemetry_snapshots (
  id            bigserial PRIMARY KEY,
  device_id     uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  collected_at  timestamptz NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT now(),
  health        jsonb NOT NULL,
  security      jsonb
);
CREATE INDEX telemetry_device_time_idx ON telemetry_snapshots(device_id, collected_at DESC);

CREATE TABLE installed_apps (
  device_id         uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  app_key           text NOT NULL,
  name              text NOT NULL,
  publisher         text,
  version           text,
  installed_at      timestamptz,
  updated_at        timestamptz,
  size_bytes        bigint,
  is_system         boolean NOT NULL DEFAULT false,
  starts_at_login   boolean,
  permissions       text[] NOT NULL DEFAULT '{}',
  last_reported_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (device_id, app_key)
);

CREATE TABLE app_usage_daily (
  device_id           uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  app_key             text NOT NULL,
  day                 date NOT NULL,
  foreground_seconds  integer NOT NULL CHECK (foreground_seconds >= 0),
  launches            integer NOT NULL DEFAULT 0 CHECK (launches >= 0),
  last_used_at        timestamptz,
  PRIMARY KEY (device_id, app_key, day)
);

CREATE TABLE alerts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id    uuid REFERENCES devices(id) ON DELETE CASCADE,
  kind         text NOT NULL,
  severity     text NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  title        text NOT NULL,
  body         text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz
);
-- At most one open alert of each kind per device.
CREATE UNIQUE INDEX alerts_open_unique ON alerts(device_id, kind) WHERE resolved_at IS NULL;
CREATE INDEX alerts_user_idx ON alerts(user_id, created_at DESC);

-- Every access to a user's data. Rows are never updated.
CREATE TABLE audit_log (
  id           bigserial PRIMARY KEY,
  owner_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_type   text NOT NULL CHECK (actor_type IN ('user', 'device', 'system')),
  actor_id     uuid,
  action       text NOT NULL,
  target_type  text,
  target_id    uuid,
  ip           inet,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_owner_idx ON audit_log(owner_id, created_at DESC);

CREATE FUNCTION audit_log_no_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log rows are immutable';
END $$;
CREATE TRIGGER audit_log_immutable BEFORE UPDATE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_no_update();

CREATE TABLE integrations (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider             text NOT NULL CHECK (provider IN ('instagram')),
  external_account_id  text NOT NULL,
  username             text,
  account_type         text,
  access_token_enc     text NOT NULL,
  token_expires_at     timestamptz,
  scopes               text[] NOT NULL DEFAULT '{}',
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider, external_account_id)
);

CREATE TABLE oauth_states (
  state       text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider    text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
