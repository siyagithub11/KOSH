import type { FastifyPluginAsync } from 'fastify';
import { audit } from '../lib/audit.js';
import { requireDevice } from '../lib/auth.js';
import { newToken, sha256 } from '../lib/crypto.js';
import { withTx } from '../lib/db.js';
import { conflict, forbidden } from '../lib/errors.js';
import { consentsFor } from '../lib/deviceView.js';
import { ingestTelemetry } from '../lib/ingest.js';
import { enrollSchema, telemetrySchema } from '../lib/schemas.js';

export const CHECK_IN_MINUTES = 15;

/** Endpoints called by the Android and Windows agents. Authenticated with the device bearer token. */
export const agentRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.deps;

  app.post('/agent/enroll', { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } }, async (req, reply) => {
    const body = enrollSchema.parse(req.body);
    const result = await withTx(db, async (tx) => {
      const { rows } = await tx.query(
        `UPDATE enrollment_codes SET used_at = now()
          WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now()
          RETURNING user_id, platform`, [sha256(body.code)]);
      const ec = rows[0];
      if (!ec) throw forbidden('invalid_code', 'This code is wrong or has expired. Create a new one in the dashboard.');
      if (ec.platform !== body.platform) {
        throw conflict('wrong_platform', `This code was created for ${ec.platform}. Create a code for ${body.platform}.`);
      }
      const token = newToken(48);
      const { rows: d } = await tx.query(
        `INSERT INTO devices (user_id, name, platform, manufacturer, model, os_version, os_build, agent_version, token_hash, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now()) RETURNING id`,
        [ec.user_id, body.name, body.platform, body.manufacturer ?? null, body.model ?? null,
         body.osVersion ?? null, body.osBuild ?? null, body.agentVersion, sha256(token)]);
      const deviceId = d[0].id;
      const consents = { health: true, ...body.consents };
      for (const [category, enabled] of Object.entries(consents)) {
        await tx.query('INSERT INTO device_consents (device_id, category, enabled) VALUES ($1, $2, $3)', [deviceId, category, enabled]);
        await tx.query('INSERT INTO consent_events (user_id, device_id, category, enabled, source) VALUES ($1, $2, $3, $4, $5)',
          [ec.user_id, deviceId, category, enabled, 'enrollment']);
      }
      await audit(tx, { ownerId: ec.user_id, actorType: 'device', actorId: deviceId, action: 'device.enrolled', targetType: 'device', targetId: deviceId }, req);
      const { rows: u } = await tx.query('SELECT email FROM users WHERE id = $1', [ec.user_id]);
      return { deviceId, token, ownerEmail: u[0].email };
    });
    return reply.code(201).send({
      deviceId: result.deviceId,
      deviceToken: result.token,
      // Shown on the device so its owner can confirm where data goes.
      reportsTo: result.ownerEmail,
      checkInMinutes: CHECK_IN_MINUTES,
    });
  });

  app.get('/agent/config', async (req) => {
    const device = requireDevice(req);
    const { rows } = await db.query('SELECT email FROM users WHERE id = $1', [device.userId]);
    return {
      deviceId: device.deviceId,
      paused: device.status === 'paused',
      consents: await consentsFor(db, device.deviceId),
      checkInMinutes: CHECK_IN_MINUTES,
      reportsTo: rows[0].email,
    };
  });

  app.post('/agent/telemetry', async (req, reply) => {
    const device = requireDevice(req);
    if (device.status === 'paused') {
      return reply.code(202).send({ accepted: false, paused: true });
    }
    const t = telemetrySchema.parse(req.body);
    const consents = await consentsFor(db, device.deviceId);
    const result = await withTx(db, (tx) => ingestTelemetry(tx, device, t, consents));
    return { accepted: true, ...result, consents, checkInMinutes: CHECK_IN_MINUTES };
  });

  /** Called by the agent when its owner uninstalls it or signs out on the device. */
  app.post('/agent/unenroll', async (req) => {
    const device = requireDevice(req);
    await audit(db, { ownerId: device.userId, actorType: 'device', actorId: device.deviceId, action: 'device.unenrolled', targetType: 'device', targetId: device.deviceId }, req);
    await db.query('DELETE FROM devices WHERE id = $1', [device.deviceId]);
    return { ok: true };
  });
};
