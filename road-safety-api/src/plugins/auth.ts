import fp from 'fastify-plugin';
import fastifyJwt from '@fastify/jwt';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { UserRole } from '@samplewave-51bit/dispatch-core';
import type { AppEnv } from '../config/env.js';
import { UnauthorizedError } from '../utils/errors.js';

export interface UserJwtPayload {
  sub: string;
  role: UserRole;
  isVerified: boolean;
  type: 'access';
}

export interface RefreshJwtPayload {
  sub: string;
  role: UserRole;
  isVerified: boolean;
  jti: string;
  familyId: string;
  type: 'refresh';
}

export interface BystanderJwtPayload {
  incidentId: string;
  sessionHash: string;
  role: 'BYSTANDER';
  type: 'bystander';
}

export type AuthContext =
  | {
      kind: 'USER';
      userId: string;
      role: UserRole;
      isVerified: boolean;
    }
  | {
      kind: 'BYSTANDER';
      incidentId: string;
      sessionHash: string;
      role: 'BYSTANDER';
    };

declare module 'fastify' {
  interface FastifyRequest {
    authContext: AuthContext | null;
  }
  interface FastifyInstance {
    authenticateUser: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    authenticateUserOrBystander: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    optionalAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    signAccessToken: (payload: Omit<UserJwtPayload, 'type'>) => string;
    signRefreshToken: (payload: Omit<RefreshJwtPayload, 'type'>) => string;
    verifyRefreshToken: (token: string) => RefreshJwtPayload;
    signBystanderToken: (payload: Omit<BystanderJwtPayload, 'type' | 'role'>) => string;
    verifyAnyToken: (token: string) => AuthContext;
  }
}

export const authPlugin = fp(async (app: FastifyInstance, opts: { env: AppEnv }) => {
  const { env } = opts;

  await app.register(fastifyJwt, {
    secret: env.JWT_SECRET,
    sign: { expiresIn: '15m' },
  });

  await app.register(fastifyJwt, {
    secret: env.JWT_REFRESH_SECRET,
    namespace: 'refresh',
    sign: { expiresIn: '7d' },
  });

  await app.register(fastifyJwt, {
    secret: env.BYSTANDER_JWT_SECRET,
    namespace: 'bystander',
    sign: { expiresIn: '2h' },
  });

  app.decorateRequest('authContext', null);

  app.decorate('signAccessToken', (payload: Omit<UserJwtPayload, 'type'>) => {
    return app.jwt.sign({ ...payload, type: 'access' });
  });

  app.decorate('signRefreshToken', (payload: Omit<RefreshJwtPayload, 'type'>) => {
    return (app as any).jwt.refresh.sign({ ...payload, type: 'refresh' });
  });

  app.decorate('verifyRefreshToken', (token: string): RefreshJwtPayload => {
    try {
      const decoded = (app as any).jwt.refresh.verify(token) as RefreshJwtPayload;
      if (!decoded || decoded.type !== 'refresh' || !decoded.sub || !decoded.jti || !decoded.familyId) {
        throw new UnauthorizedError('Invalid refresh token');
      }
      return decoded;
    } catch {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }
  });

  app.decorate(
    'signBystanderToken',
    (payload: Omit<BystanderJwtPayload, 'type' | 'role'>) => {
      return (app as any).jwt.bystander.sign({
        ...payload,
        role: 'BYSTANDER',
        type: 'bystander',
      });
    },
  );

  const verifyAnyToken = (token: string): AuthContext => {
    try {
      const userPayload = app.jwt.verify<UserJwtPayload>(token);
      if (userPayload && userPayload.type === 'access' && userPayload.sub) {
        return {
          kind: 'USER',
          userId: userPayload.sub,
          role: userPayload.role,
          isVerified: Boolean(userPayload.isVerified),
        };
      }
    } catch {
      // Fall through to bystander token check
    }

    try {
      const bystanderPayload = (app as any).jwt.bystander.verify(token) as BystanderJwtPayload;
      if (
        bystanderPayload &&
        bystanderPayload.type === 'bystander' &&
        bystanderPayload.incidentId
      ) {
        return {
          kind: 'BYSTANDER',
          incidentId: bystanderPayload.incidentId,
          sessionHash: bystanderPayload.sessionHash,
          role: 'BYSTANDER',
        };
      }
    } catch {
      // Invalid for both
    }

    throw new UnauthorizedError('Invalid or expired token');
  };

  app.decorate('verifyAnyToken', verifyAnyToken);

  app.decorate('authenticateUser', async (request: FastifyRequest) => {
    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing Bearer token');
    }
    const token = authHeader.slice(7).trim();
    try {
      const payload = app.jwt.verify<UserJwtPayload>(token);
      if (payload.type !== 'access' || !payload.sub) {
        throw new UnauthorizedError('Invalid access token');
      }
      request.authContext = {
        kind: 'USER',
        userId: payload.sub,
        role: payload.role,
        isVerified: Boolean(payload.isVerified),
      };
    } catch {
      throw new UnauthorizedError('Invalid or expired access token');
    }
  });

  app.decorate('authenticateUserOrBystander', async (request: FastifyRequest) => {
    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing Bearer token');
    }
    const token = authHeader.slice(7).trim();
    request.authContext = verifyAnyToken(token);
  });

  app.decorate('optionalAuth', async (request: FastifyRequest) => {
    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      request.authContext = null;
      return;
    }
    const token = authHeader.slice(7).trim();
    request.authContext = verifyAnyToken(token);
  });
});
