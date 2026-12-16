import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  AuthResponseSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
} from '@samplewave-51bit/dispatch-core';
import { withTransaction } from '../../db/pool.js';
import { ConflictError, UnauthorizedError, ValidationError } from '../../utils/errors.js';
import { insertAuditLog } from '../audit/auditRepo.js';

const RefreshRequestSchema = z.object({
  refreshToken: z.string().min(1),
});

export function registerAuthRoutes(app: FastifyInstance, pool: Pool): void {
  app.post(
    '/api/v1/auth/register',
    {
      config: {
        rateLimit: {
          max: process.env.NODE_ENV === 'test' ? 10000 : 20,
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
        const createdUser = await withTransaction(pool, async (client) => {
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

          await insertAuditLog(client, {
            actorId: user.id,
            actorRole: user.role,
            action: 'USER_REGISTERED',
            targetType: 'USER',
            targetId: user.id,
            metadata: { role: user.role },
            ipAddress: request.ip,
          });

          return user;
        });

        const accessToken = app.signAccessToken({
          sub: createdUser.id,
          role: createdUser.role,
          isVerified: createdUser.is_verified,
        });
        const refreshToken = app.signRefreshToken({
          sub: createdUser.id,
          role: createdUser.role,
          isVerified: createdUser.is_verified,
        });

        const responseBody = AuthResponseSchema.parse({
          accessToken,
          refreshToken,
          user: {
            id: createdUser.id,
            role: createdUser.role,
            name: createdUser.name,
            phone: createdUser.phone,
            isVerified: createdUser.is_verified,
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
          max: process.env.NODE_ENV === 'test' ? 10000 : 30,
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
      }>(
        `SELECT id, role, name, phone, password_hash, is_verified
         FROM users
         WHERE phone = $1 OR email = $1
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
      const refreshToken = app.signRefreshToken({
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
          max: process.env.NODE_ENV === 'test' ? 10000 : 30,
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

      const userRes = await pool.query<{
        id: string;
        role: 'BYSTANDER' | 'AMBULANCE' | 'PROFESSIONAL' | 'ADMIN';
        name: string;
        phone: string;
        is_verified: boolean;
      }>(
        `SELECT id, role, name, phone, is_verified
         FROM users
         WHERE id = $1`,
        [decoded.sub],
      );

      if ((userRes.rowCount ?? 0) === 0) {
        throw new UnauthorizedError('User no longer exists');
      }

      const user = userRes.rows[0];
      const accessToken = app.signAccessToken({
        sub: user.id,
        role: user.role,
        isVerified: user.is_verified,
      });
      const refreshToken = app.signRefreshToken({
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
}
