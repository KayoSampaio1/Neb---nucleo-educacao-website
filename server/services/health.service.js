import { getPool, pool } from '../db/pool.js'
import { env } from '../config/env.js'

export const getHealth = () => ({
  service: 'neb-api',
  status: 'ok',
  databaseConfigured: Boolean(pool),
  environment: env.nodeEnv,
})

export const checkDatabase = async () => {
  const database = getPool()
  await database.query('SELECT 1')
  return { status: 'ok' }
}
