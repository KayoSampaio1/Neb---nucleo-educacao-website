import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { randomUUID } from 'node:crypto'
import { env } from '../config/env.js'
import { getPool } from '../db/pool.js'
import { AppError } from '../errors/AppError.js'
import { publicUser } from '../validators/auth.schemas.js'
import { createSession, findActiveSession, revokeAllUserSessions, revokeSession } from './session.service.js'

const userFields = 'id, name, email, role, password_hash, first_access, first_access_code, first_access_expires_at, first_access_attempts, active'

const createToken = (userId, config) => {
  const jti = randomUUID()
  const token = jwt.sign({ sub: userId, jti }, config.jwtSecret, { expiresIn: config.jwtExpiresIn })
  const payload = jwt.decode(token)
  return { token, jti, expiresAt: new Date(payload.exp * 1000) }
}

const issueSessionToken = async (userId, database, config) => {
  const session = createToken(userId, config)
  await createSession({ userId, jti: session.jti, expiresAt: session.expiresAt }, database)
  return session.token
}

const firstAccessInvalid = () => new AppError('N\\u00e3o foi poss\\u00edvel concluir o primeiro acesso.', 401, 'FIRST_ACCESS_INVALID')

const findUserByEmail = async (database, email) => {
  const result = await database.query(
    `SELECT ${userFields} FROM public.users WHERE lower(email) = lower($1) LIMIT 1 FOR UPDATE`,
    [email],
  )
  return result.rows[0] || null
}

export const getAuthenticatedUser = async (userId) => {
  const result = await getPool().query(
    'SELECT id, name, email, role, first_access, active FROM public.users WHERE id = $1 LIMIT 1',
    [userId],
  )
  const user = result.rows[0]

  if (!user || !user.active) throw new AppError('N\\u00e3o autenticado.', 401, 'UNAUTHENTICATED')
  if (user.first_access) throw new AppError('Primeiro acesso pendente.', 403, 'FIRST_ACCESS_REQUIRED')
  return user
}

export const authenticate = async (email, password, database = getPool(), config = env) => {
  if (!config.jwtSecret) throw new AppError('JWT_SECRET n\\u00e3o configurado.', 503, 'AUTH_NOT_CONFIGURED')

  const client = await database.connect()
  let transactionOpen = false

  try {
    await client.query('BEGIN')
    transactionOpen = true

    const user = await findUserByEmail(client, email)
    const validPassword = user?.password_hash
      ? await bcrypt.compare(password, user.password_hash)
      : false

    if (!user || !user.active || !validPassword) {
      throw new AppError('E-mail ou senha inv\\u00e1lidos.', 401, 'INVALID_CREDENTIALS')
    }

    if (user.first_access) {
      throw new AppError('Primeiro acesso pendente.', 403, 'FIRST_ACCESS_REQUIRED')
    }

    const token = await issueSessionToken(user.id, client, config)
    await client.query('COMMIT')
    transactionOpen = false
    return { token, user: publicUser(user) }
  } catch (error) {
    if (transactionOpen) await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export const validateSessionToken = async (token, database, config = env) => {
  if (!token || !config.jwtSecret) throw new AppError('N\\u00e3o autenticado.', 401, 'UNAUTHENTICATED')

  let payload
  try {
    payload = jwt.verify(token, config.jwtSecret)
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      throw new AppError('N\\u00e3o autenticado.', 401, 'UNAUTHENTICATED')
    }
    throw error
  }

  if (!payload.jti) throw new AppError('N\\u00e3o autenticado.', 401, 'UNAUTHENTICATED')
  const session = await findActiveSession(payload.jti, payload.sub, database)
  if (!session) throw new AppError('N\\u00e3o autenticado.', 401, 'UNAUTHENTICATED')
  return { payload, session }
}

export const revokeTokenSession = async (token, database, config = env) => {
  if (!token) return 0
  const sessionDatabase = database || getPool()
  try {
    const { payload } = await validateSessionToken(token, sessionDatabase, config)
    return revokeSession(payload.jti, sessionDatabase)
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') return 0
    throw error
  }
}

export const changeFirstAccessPassword = async (
  { email, firstAccessCode, newPassword },
  database = getPool(),
  config = env,
) => {
  if (!config.jwtSecret) throw new AppError('JWT_SECRET n\\u00e3o configurado.', 503, 'AUTH_NOT_CONFIGURED')

  const client = await database.connect()
  let transactionOpen = false

  try {
    await client.query('BEGIN')
    transactionOpen = true

    const result = await client.query(
      `SELECT ${userFields} FROM public.users WHERE lower(email) = lower($1) LIMIT 1 FOR UPDATE`,
      [email],
    )
    const user = result.rows[0]

    if (!user) {
      await client.query('COMMIT')
      transactionOpen = false
      throw firstAccessInvalid()
    }

    const now = Date.now()
    const expired = user.first_access_expires_at
      ? now >= new Date(user.first_access_expires_at).getTime()
      : false
    const attemptsExceeded = user.first_access_attempts >= config.firstAccessMaxAttempts
    const codeMatches = user.first_access_code
      ? await bcrypt.compare(firstAccessCode, user.first_access_code)
      : false

    if (!user.active || !user.first_access || expired || attemptsExceeded || !codeMatches) {
      await client.query(
        `UPDATE public.users
         SET first_access_attempts = first_access_attempts + 1
         WHERE id = $1 AND first_access = true AND first_access_attempts < $2`,
        [user.id, config.firstAccessMaxAttempts],
      )
      await client.query('COMMIT')
      transactionOpen = false
      throw firstAccessInvalid()
    }

    const passwordHash = await bcrypt.hash(newPassword, 12)
    const updated = await client.query(
      `UPDATE public.users
       SET password_hash = $1,
           first_access = false,
           first_access_code = NULL,
           first_access_expires_at = NULL,
           first_access_attempts = 0
       WHERE id = $2
         AND active = true
         AND first_access = true
         AND first_access_attempts < $3
       RETURNING id, name, email, role, first_access, active`,
      [passwordHash, user.id, config.firstAccessMaxAttempts],
    )

    if (updated.rowCount !== 1) {
      await client.query('ROLLBACK')
      transactionOpen = false
      throw firstAccessInvalid()
    }

    await revokeAllUserSessions(user.id, client)
    const session = createToken(user.id, config)
    await createSession({ userId: user.id, jti: session.jti, expiresAt: session.expiresAt }, client)
    await client.query('COMMIT')
    transactionOpen = false
    return { token: session.token, user: publicUser(updated.rows[0]) }
  } catch (error) {
    if (transactionOpen) await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}
