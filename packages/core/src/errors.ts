interface AppErrorOptions {
  code: string
  httpStatus: number
  expose?: boolean
  details?: unknown
  cause?: unknown
}

/** Base class for errors the API maps to a JSON error response. */
export class AppError extends Error {
  readonly code: string
  readonly httpStatus: number
  /** Whether `message` is safe to show to the client. */
  readonly expose: boolean
  readonly details?: unknown

  constructor(message: string, options: AppErrorOptions) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = new.target.name
    this.code = options.code
    this.httpStatus = options.httpStatus
    this.expose = options.expose ?? true
    if (options.details !== undefined) this.details = options.details
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found') {
    super(message, { code: 'not_found', httpStatus: 404 })
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Sign in required') {
    super(message, { code: 'unauthorized', httpStatus: 401 })
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Not allowed') {
    super(message, { code: 'forbidden', httpStatus: 403 })
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, { code: 'validation_failed', httpStatus: 400, details })
  }
}

/** A data-access call tried to cross or escape its tenant boundary. Always a bug. */
export class TenantViolationError extends AppError {
  constructor(message: string) {
    super(message, { code: 'tenant_violation', httpStatus: 500, expose: false })
  }
}

/** A queued job that must not be retried (bad shape, unknown type, permanent failure). */
export class NonRetryableJobError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(message, { code: 'non_retryable_job', httpStatus: 500, expose: false, cause })
  }
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError
}
