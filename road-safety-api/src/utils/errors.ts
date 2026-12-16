import type { ErrorCode } from '@samplewave-51bit/dispatch-core';

export class AppError extends Error {
  statusCode: number;
  code: ErrorCode;
  details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(401, 'UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Insufficient permissions') {
    super(403, 'FORBIDDEN', message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(404, 'NOT_FOUND', message);
  }
}

export class ConflictError extends AppError {
  constructor(
    message: string,
    code: ErrorCode = 'CONFLICT_ALREADY_CLAIMED',
    details?: Record<string, unknown>,
  ) {
    super(409, code, message, details);
  }
}

export class InvalidStateTransitionError extends AppError {
  constructor(message: string) {
    super(409, 'INVALID_STATE_TRANSITION', message);
  }
}
