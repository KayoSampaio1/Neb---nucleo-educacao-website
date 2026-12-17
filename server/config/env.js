import 'dotenv/config'

const parseBoolean = (value, fallback) => {
  if (value === undefined) return fallback
  return value.toLowerCase() === 'true'
}

const parseOrigins = (value) => (value || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

export const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3001),
  databaseUrl: process.env.DATABASE_URL || '',
  databaseSsl: parseBoolean(process.env.DATABASE_SSL, true),
  corsOrigins: parseOrigins(process.env.CORS_ORIGIN),
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  cookieSameSite: process.env.COOKIE_SAMESITE || 'lax',
  cookieSecure: parseBoolean(process.env.COOKIE_SECURE, process.env.NODE_ENV === 'production'),
  authCookieName: process.env.AUTH_COOKIE_NAME || 'neb_session',
  csrfCookieName: process.env.CSRF_COOKIE_NAME || 'neb_csrf',
  firstAccessMaxAttempts: Number(process.env.FIRST_ACCESS_MAX_ATTEMPTS || 5),
})

export const isProduction = env.nodeEnv === 'production'
