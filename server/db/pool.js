import { readFileSync } from 'node:fs'
import pg from 'pg'
import { env } from '../config/env.js'

const { Pool } = pg
const supabaseCaCertificate = readFileSync(
  new URL('../certs/prod-ca-2021.crt', import.meta.url),
  'utf8',
)

export const pool = env.databaseUrl
  ? new Pool({
      connectionString: env.databaseUrl,
      ssl: env.databaseSsl
        ? { ca: supabaseCaCertificate, rejectUnauthorized: true }
        : false,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    })
  : null

export const getPool = () => {
  if (!pool) {
    const error = new Error('DATABASE_URL não configurada.')
    error.code = 'DATABASE_NOT_CONFIGURED'
    throw error
  }
  return pool
}
