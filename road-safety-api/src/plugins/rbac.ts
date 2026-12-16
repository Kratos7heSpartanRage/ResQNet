import type { FastifyRequest } from 'fastify';
import type { UserRole } from '@samplewave-51bit/dispatch-core';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export function requireRoles(allowedRoles: readonly UserRole[]) {
  return async (request: FastifyRequest) => {
    if (!request.authContext) {
      throw new UnauthorizedError('Authentication required');
    }
    if (request.authContext.kind !== 'USER') {
      throw new ForbiddenError('Account authentication required for this action');
    }
    if (!allowedRoles.includes(request.authContext.role)) {
      throw new ForbiddenError(
        `Role ${request.authContext.role} is not permitted to perform this action`,
      );
    }
  };
}
