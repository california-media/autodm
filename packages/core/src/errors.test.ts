import { describe, expect, it } from 'vitest'
import {
  ForbiddenError,
  NonRetryableJobError,
  NotFoundError,
  TenantViolationError,
  UnauthorizedError,
  ValidationError,
  isAppError,
} from './errors.ts'

describe('app errors', () => {
  it('carries code, status and exposure', () => {
    expect(new NotFoundError('nope')).toMatchObject({ code: 'not_found', httpStatus: 404, expose: true })
    expect(new UnauthorizedError('who')).toMatchObject({ code: 'unauthorized', httpStatus: 401 })
    expect(new ForbiddenError('no')).toMatchObject({ code: 'forbidden', httpStatus: 403 })
    expect(new ValidationError('bad', { field: 'x' })).toMatchObject({
      code: 'validation_failed',
      httpStatus: 400,
      details: { field: 'x' },
    })
  })

  it('hides internal errors from clients', () => {
    expect(new TenantViolationError('x')).toMatchObject({ code: 'tenant_violation', httpStatus: 500, expose: false })
    expect(new NonRetryableJobError('x')).toMatchObject({ code: 'non_retryable_job', expose: false })
  })

  it('recognizes app errors only', () => {
    expect(isAppError(new NotFoundError('x'))).toBe(true)
    expect(isAppError(new Error('x'))).toBe(false)
    expect(isAppError('x')).toBe(false)
  })

  it('keeps the subclass name for logs', () => {
    expect(new ForbiddenError('x').name).toBe('ForbiddenError')
  })
})
