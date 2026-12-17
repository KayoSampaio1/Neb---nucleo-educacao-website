import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import { test } from 'node:test'
import { authenticate, changeFirstAccessPassword } from './auth.service.js'

const secret = 'unit-test-secret'

const makeConcurrentDatabase = async () => {
  const user = {
    id: '00000000-0000-0000-0000-000000000010',
    name: 'Usuário de teste',
    email: 'concurrency@example.com',
    role: 'aluno',
    password_hash: await bcrypt.hash('Senha-antiga-123!', 4),
    first_access: true,
    first_access_code: await bcrypt.hash('codigo-seguro', 4),
    first_access_expires_at: new Date(Date.now() + 60_000).toISOString(),
    first_access_attempts: 0,
    active: true,
  }
  const calls = []
  let locked = false
  let resolveFirstLock
  const firstLockAcquired = new Promise((resolve) => { resolveFirstLock = resolve })

  const acquire = async () => {
    if (!locked) {
      locked = true
      resolveFirstLock()
      return
    }
    await new Promise((resolve) => {
      const waitForLock = () => {
        if (!locked) {
          locked = true
          resolve()
        } else {
          setImmediate(waitForLock)
        }
      }
      waitForLock()
    })
  }

  const release = () => { locked = false }
  const makeClient = () => {
    let ownsLock = false
    return {
      async query(sql, params) {
        calls.push({ sql, params })
        if (sql === 'BEGIN') return { rows: [], rowCount: 0 }
        if (sql.includes('FOR UPDATE')) {
          await acquire()
          ownsLock = true
          return { rows: [{ ...user }], rowCount: 1 }
        }
        if (sql.includes('SET password_hash')) {
          user.password_hash = params[0]
          user.first_access = false
          user.first_access_code = null
          user.first_access_expires_at = null
          user.first_access_attempts = 0
          return { rows: [{ ...user }], rowCount: 1 }
        }
        if (sql.includes('UPDATE public.auth_sessions')) return { rows: [], rowCount: 0 }
        if (sql.includes('INSERT INTO public.auth_sessions')) return { rows: [], rowCount: 1 }
        if (sql === 'COMMIT' || sql === 'ROLLBACK') {
          if (ownsLock) {
            ownsLock = false
            release()
          }
          return { rows: [], rowCount: 0 }
        }
        throw new Error('Consulta inesperada no teste de concorrência.')
      },
      release() {
        if (ownsLock) release()
      },
    }
  }

  return {
    user,
    calls,
    firstLockAcquired,
    connect: async () => makeClient(),
  }
}

test('login aguarda a troca de senha e não cria sessão com credencial antiga', async () => {
  const database = await makeConcurrentDatabase()
  const changePromise = changeFirstAccessPassword(
    {
      email: 'concurrency@example.com',
      firstAccessCode: 'codigo-seguro',
      newPassword: 'Senha-definitiva-123!',
    },
    database,
    { jwtSecret: secret, jwtExpiresIn: '1h', firstAccessMaxAttempts: 5 },
  )

  await database.firstLockAcquired
  const loginPromise = authenticate(
    'concurrency@example.com',
    'Senha-antiga-123!',
    database,
    { jwtSecret: secret, jwtExpiresIn: '1h' },
  )

  const [changeResult, loginResult] = await Promise.allSettled([changePromise, loginPromise])

  assert.equal(changeResult.status, 'fulfilled')
  assert.equal(loginResult.status, 'rejected')
  assert.equal(loginResult.reason.code, 'INVALID_CREDENTIALS')
  assert.equal(database.calls.filter((call) => call.sql.includes('INSERT INTO public.auth_sessions')).length, 1)
})
