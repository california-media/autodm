import { cors } from 'hono/cors'

/** Credentialed CORS for the web app only. The function form avoids echoing the origin to strangers. */
export const appCors = (appOrigin: string) =>
  cors({
    origin: (origin) => (origin === appOrigin ? origin : null),
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['content-type'],
    exposeHeaders: ['x-request-id'],
    maxAge: 600,
  })
