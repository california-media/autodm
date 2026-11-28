import { pino } from 'pino'
import type { Env } from './env.ts'

export type Logger = pino.Logger

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-origin-verify"]',
  'headers.authorization',
  'headers.cookie',
  'headers["x-origin-verify"]',
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  '*.password',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.secret',
  'MONGODB_URI',
  '*.MONGODB_URI',
]

export interface CreateLoggerOptions {
  level: Env['LOG_LEVEL']
  bindings?: Record<string, unknown>
  destination?: pino.DestinationStream
}

export function createLogger(opts: CreateLoggerOptions): Logger {
  const logger = pino(
    {
      level: opts.level,
      redact: { paths: REDACT_PATHS, censor: '[redacted]' },
      base: undefined,
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    opts.destination,
  )
  return opts.bindings ? logger.child(opts.bindings) : logger
}
