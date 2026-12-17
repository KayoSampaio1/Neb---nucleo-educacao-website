import { randomUUID } from 'node:crypto'
import { getPool } from '../db/pool.js'

export const createSession = async (
  { userId, jti = randomUUID(), issuedAt = new Date(), expiresAt },
  database = getPool(),
) => {
  await database.query(
    `INSERT INTO public.auth_sessions (jti, user_id, issued_at, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [jti, userId, issuedAt, expiresAt],
  )
  return jti
}

export const findActiveSession = async (jti, userId, database = getPool()) => {
  const result = await database.query(
    `SELECT jti, user_id, issued_at, expires_at, revoked_at
     FROM public.auth_sessions
     WHERE jti = $1
       AND user_id = $2
       AND revoked_at IS NULL
       AND expires_at > now()
     LIMIT 1`,
    [jti, userId],
  )
  return result.rows[0] || null
}

export const revokeSession = async (jti, database = getPool()) => {
  const result = await database.query(
    `UPDATE public.auth_sessions
     SET revoked_at = now()
     WHERE jti = $1 AND revoked_at IS NULL`,
    [jti],
  )
  return result.rowCount
}

export const revokeAllUserSessions = async (userId, database = getPool()) => {
  const result = await database.query(
    `UPDATE public.auth_sessions
     SET revoked_at = now()
     WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  )
  return result.rowCount
}
