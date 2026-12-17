import assert from 'node:assert/strict'
import { test } from 'node:test'
import jwt from 'jsonwebtoken'
import { revokeTokenSession, validateSessionToken } from './auth.service.js'

const secret = 'unit-test-secret'
const emptySessionDatabase = {
  async query() {
    return { rows: [], rowCount: 0 }
  },
}

test('rejeita JWT sem sessão ativa correspondente', async () => {
  const token = jwt.sign({ sub: 'user-id', jti: 'revoked-session' }, secret, { expiresIn: '1h' })

  await assert.rejects(
    () => validateSessionToken(token, emptySessionDatabase, { jwtSecret: secret }),
    { code: 'UNAUTHENTICATED', statusCode: 401 },
  )
})

test('rejeita JWT expirado', async () => {
  const token = jwt.sign({ sub: 'user-id', jti: 'expired-session' }, secret, { expiresIn: -1 })

  await assert.rejects(
    () => validateSessionToken(token, emptySessionDatabase, { jwtSecret: secret }),
    { code: 'UNAUTHENTICATED', statusCode: 401 },
  )
})

test('rejeita JWT sem jti', async () => {
  const token = jwt.sign({ sub: 'user-id' }, secret, { expiresIn: '1h' })

  await assert.rejects(
    () => validateSessionToken(token, emptySessionDatabase, { jwtSecret: secret }),
    { code: 'UNAUTHENTICATED', statusCode: 401 },
  )
})

test('revoga somente o jti da sessão atual no logout', async () => {
  const calls = []
  const database = {
    async query(sql, params) {
      calls.push({ sql, params })
      if (sql.startsWith('SELECT')) {
        return { rows: [{ jti: 'current-session', user_id: 'user-id' }], rowCount: 1 }
      }
      return { rows: [], rowCount: 1 }
    },
  }
  const token = jwt.sign({ sub: 'user-id', jti: 'current-session' }, secret, { expiresIn: '1h' })

  await revokeTokenSession(token, database, { jwtSecret: secret })

  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1].params, ['current-session'])
  assert.match(calls[1].sql, /SET revoked_at = now\(\)/)
})
