import crypto from 'node:crypto';
import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import {
  AuthResponseSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
} from '@samplewave-51bit/dispatch-core';
import { withTransaction } from '../../db/pool.js';
import {
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from '../../utils/errors.js';
import { insertAuditLog } from '../audit/auditRepo.js';

const RefreshRequestSchema = z.object({
  refreshToken: z.string().min(1),
});

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function issueRefreshTokenRecord(
  db: Pool | PoolClient,
  app: FastifyInstance,
  user: { id: string; role: 'BYSTANDER' | 'AMBULANCE' | 'PROFESSIONAL' | 'ADMIN'; is_verified: boolean },
  familyId: string,
): Promise<{ jti: string; refreshToken: string }> {
  const jti = crypto.randomUUID();
  const refreshToken = app.signRefreshToken({
    sub: user.id,
    role: user.role,
    isVerified: user.is_verified,
    jti,
    familyId,
  });

  await db.query(
    `INSERT INTO refresh_tokens (jti, family_id, user_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days')`,
    [jti, familyId, user.id, hashToken(refreshToken)],
  );

  return { jti, refreshToken };
}

export function registerAuthRoutes(
  app: FastifyInstance,
  pool: Pool,
  options: { rateLimitMaxOverride?: number } = {},
): void {
  const loginMax =
    options.rateLimitMaxOverride ??
    app.env.RATE_LIMIT_GLOBAL_MAX ??
    (process.env.NODE_ENV === 'test' ? 10000 : 30);
  const registerMax =
    options.rateLimitMaxOverride ??
    app.env.RATE_LIMIT_GLOBAL_MAX ??
    (process.env.NODE_ENV === 'test' ? 10000 : 20);
  const refreshMax =
    options.rateLimitMaxOverride ??
    app.env.RATE_LIMIT_GLOBAL_MAX ??
    (process.env.NODE_ENV === 'test' ? 10000 : 30);

  app.post(
    '/api/v1/auth/register',
    {
      config: {
        rateLimit: {
          max: registerMax,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const parsed = RegisterRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid registration payload', {
          issues: parsed.error.issues,
        });
      }

      const data = parsed.data;

      if (data.role === 'ADMIN') {
        throw new ForbiddenError('Admin registration is not permitted via public signup');
      }

      const isResponder = data.role === 'AMBULANCE' || data.role === 'PROFESSIONAL';
      if (isResponder && !data.responderProfile) {
        throw new ValidationError(
          'responderProfile is required for AMBULANCE and PROFESSIONAL roles',
        );
      }
      if (
        isResponder &&
        data.responderProfile &&
        data.responderProfile.responderType !== data.role
      ) {
        throw new ValidationError('responderType must match user role');
      }

      const passwordHash = await argon2.hash(data.password);

      try {
        const result = await withTransaction(pool, async (client) => {
          const isVerified = data.role === 'BYSTANDER';

          const userRes = await client.query<{
            id: string;
            role: 'BYSTANDER' | 'AMBULANCE' | 'PROFESSIONAL' | 'ADMIN';
            name: string;
            phone: string;
            is_verified: boolean;
          }>(
            `INSERT INTO users (role, name, phone, email, password_hash, is_verified, consent_location_share)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING id, role, name, phone, is_verified`,
            [
              data.role,
              data.name,
              data.phone,
              data.email ?? null,
              passwordHash,
              isVerified,
              data.consentLocationShare,
            ],
          );

          const user = userRes.rows[0];

          if (isResponder && data.responderProfile) {
            await client.query(
              `INSERT INTO responder_profiles (
                 user_id, responder_type, vehicle_number, license_or_cert_id,
                 verification_status, operational_status
               )
               VALUES ($1, $2, $3, $4, 'PENDING', 'OFFLINE')`,
              [
                user.id,
                data.responderProfile.responderType,
                data.responderProfile.vehicleNumber ?? null,
                data.responderProfile.licenseOrCertId,
              ],
            );
          }

          const familyId = crypto.randomUUID();
          const { refreshToken } = await issueRefreshTokenRecord(client, app, user, familyId);

          await insertAuditLog(client, {
            actorId: user.id,
            actorRole: user.role,
            action: 'USER_REGISTERED',
            targetType: 'USER',
            targetId: user.id,
            metadata: { role: user.role },
            ipAddress: request.ip,
          });

          return { user, refreshToken };
        });

        const accessToken = app.signAccessToken({
          sub: result.user.id,
          role: result.user.role,
          isVerified: result.user.is_verified,
        });

        const responseBody = AuthResponseSchema.parse({
          accessToken,
          refreshToken: result.refreshToken,
          user: {
            id: result.user.id,
            role: result.user.role,
            name: result.user.name,
            phone: result.user.phone,
            isVerified: result.user.is_verified,
          },
        });

        return reply.code(201).send(responseBody);
      } catch (err: any) {
        if (err?.code === '23505') {
          throw new ConflictError(
            'A user with that phone or email already exists',
            'VALIDATION_ERROR',
          );
        }
        throw err;
      }
    },
  );

  app.post(
    '/api/v1/auth/login',
    {
      config: {
        rateLimit: {
          max: loginMax,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const parsed = LoginRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid login payload', {
          issues: parsed.error.issues,
        });
      }

      const { phoneOrEmail, password } = parsed.data;
      const userRes = await pool.query<{
        id: string;
        role: 'BYSTANDER' | 'AMBULANCE' | 'PROFESSIONAL' | 'ADMIN';
        name: string;
        phone: string;
        password_hash: string;
        is_verified: boolean;
        verification_status: string | null;
      }>(
        `SELECT u.id, u.role, u.name, u.phone, u.password_hash, u.is_verified,
                rp.verification_status
         FROM users u
         LEFT JOIN responder_profiles rp ON rp.user_id = u.id
         WHERE u.phone = $1 OR u.email = $1
         LIMIT 1`,
        [phoneOrEmail],
      );

      if ((userRes.rowCount ?? 0) === 0) {
        throw new UnauthorizedError('Invalid credentials');
      }

      const user = userRes.rows[0];
      const valid = await argon2.verify(user.password_hash, password);
      if (!valid) {
        throw new UnauthorizedError('Invalid credentials');
      }

      if (user.verification_status === 'SUSPENDED') {
        throw new ForbiddenError('Responder account is suspended');
      }

      const familyId = crypto.randomUUID();
      const { refreshToken } = await issueRefreshTokenRecord(pool, app, user, familyId);

      await insertAuditLog(pool, {
        actorId: user.id,
        actorRole: user.role,
        action: 'USER_LOGIN',
        targetType: 'USER',
        targetId: user.id,
        ipAddress: request.ip,
      });

      const accessToken = app.signAccessToken({
        sub: user.id,
        role: user.role,
        isVerified: user.is_verified,
      });

      const responseBody = AuthResponseSchema.parse({
        accessToken,
        refreshToken,
        user: {
          id: user.id,
          role: user.role,
          name: user.name,
          phone: user.phone,
          isVerified: user.is_verified,
        },
      });

      return reply.code(200).send(responseBody);
    },
  );

  app.post(
    '/api/v1/auth/refresh',
    {
      config: {
        rateLimit: {
          max: refreshMax,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const parsed = RefreshRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid refresh payload', {
          issues: parsed.error.issues,
        });
      }

      const decoded = app.verifyRefreshToken(parsed.data.refreshToken);
      const presentedHash = hashToken(parsed.data.refreshToken);

      const outcome = await withTransaction(pool, async (client) => {
        const tokenRes = await client.query<{
          jti: string;
          family_id: string;
          user_id: string;
          token_hash: string;
          expires_at: Date;
          revoked_at: Date | null;
        }>(
          `SELECT jti, family_id, user_id, token_hash, expires_at, revoked_at
           FROM refresh_tokens
           WHERE jti = $1
           FOR UPDATE`,
          [decoded.jti],
        );

        if ((tokenRes.rowCount ?? 0) === 0) {
          return { status: 'INVALID' as const };
        }

        const stored = tokenRes.rows[0];
        if (stored.token_hash !== presentedHash) {
          return { status: 'INVALID' as const };
        }

        if (stored.revoked_at !== null) {
          // Reuse detected: revoke entire token family and log security alert
          await client.query(
            `UPDATE refresh_tokens
             SET revoked_at = COALESCE(revoked_at, NOW())
             WHERE family_id = $1`,
            [stored.family_id],
          );
          await insertAuditLog(client, {
            actorId: stored.user_id,
            actorRole: decoded.role,
            action: 'REFRESH_TOKEN_REUSE_DETECTED',
            targetType: 'USER',
            targetId: stored.user_id,
            metadata: { familyId: stored.family_id, replayedJti: stored.jti },
            ipAddress: request.ip,
          });
          return { status: 'REUSED' as const };
        }

        if (stored.expires_at.getTime() <= Date.now()) {
          return { status: 'EXPIRED' as const };
        }

        const userRes = await client.query<{
          id: string;
          role: 'BYSTANDER' | 'AMBULANCE' | 'PROFESSIONAL' | 'ADMIN';
          name: string;
          phone: string;
          is_verified: boolean;
          verification_status: string | null;
        }>(
          `SELECT u.id, u.role, u.name, u.phone, u.is_verified, rp.verification_status
           FROM users u
           LEFT JOIN responder_profiles rp ON rp.user_id = u.id
           WHERE u.id = $1`,
          [stored.user_id],
        );

        if ((userRes.rowCount ?? 0) === 0) {
          return { status: 'INVALID' as const };
        }

        const user = userRes.rows[0];
        if (user.verification_status === 'SUSPENDED') {
          await client.query(
            `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, NOW()) WHERE family_id = $1`,
            [stored.family_id],
          );
          return { status: 'SUSPENDED' as const };
        }

        const rotated = await issueRefreshTokenRecord(client, app, user, stored.family_id);

        await client.query(
          `UPDATE refresh_tokens
           SET revoked_at = NOW(), replaced_by_jti = $2
           WHERE jti = $1`,
          [stored.jti, rotated.jti],
        );

        return {
          status: 'OK' as const,
          user,
          refreshToken: rotated.refreshToken,
        };
      });

      if (outcome.status === 'SUSPENDED') {
        throw new ForbiddenError('Responder account is suspended');
      }
      if (outcome.status !== 'OK') {
        throw new UnauthorizedError('Invalid, expired, or revoked refresh token');
      }

      const accessToken = app.signAccessToken({
        sub: outcome.user.id,
        role: outcome.user.role,
        isVerified: outcome.user.is_verified,
      });

      const responseBody = AuthResponseSchema.parse({
        accessToken,
        refreshToken: outcome.refreshToken,
        user: {
          id: outcome.user.id,
          role: outcome.user.role,
          name: outcome.user.name,
          phone: outcome.user.phone,
          isVerified: outcome.user.is_verified,
        },
      });

      return reply.code(200).send(responseBody);
    },
  );

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const parsed = RefreshRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ValidationError('Invalid logout payload', {
        issues: parsed.error.issues,
      });
    }

    const decoded = app.verifyRefreshToken(parsed.data.refreshToken);

    await withTransaction(pool, async (client) => {
      await client.query(
        `UPDATE refresh_tokens
         SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE family_id = $1`,
        [decoded.familyId],
      );
      await insertAuditLog(client, {
        actorId: decoded.sub,
        actorRole: decoded.role,
        action: 'USER_LOGOUT',
        targetType: 'USER',
        targetId: decoded.sub,
        metadata: { familyId: decoded.familyId },
        ipAddress: request.ip,
      });
    });

    return reply.code(200).send({ ok: true });
  });
}
