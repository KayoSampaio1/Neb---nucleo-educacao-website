import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSession, findActiveSession, revokeAllUserSessions, revokeSession } from './session.service.js'

const makeDatabase = (rows = []) => {
  const calls = []
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params })
      if (sql.startsWith('SELECT')) return { rows, rowCount: rows.length }
      return { rows: [], rowCount: 1 }
    },
  }
}

test('registra uma sessão com jti e validade', async () => {
  const database = makeDatabase()
  const jti = await createSession({
    userId: 'user-id',
    jti: 'session-id',
    issuedAt: new Date('2026-01-01T00:00:00.000Z'),
    expiresAt: new Date('2026-01-01T01:00:00.000Z'),
  }, database)

  assert.equal(jti, 'session-id')
  assert.match(database.calls[0].sql, /INSERT INTO public.auth_sessions/)
  assert.deepEqual(database.calls[0].params, [
    'session-id',
    'user-id',
    new Date('2026-01-01T00:00:00.000Z'),
    new Date('2026-01-01T01:00:00.000Z'),
  ])
})

test('consulta somente sessões ativas e revoga sessão individual', async () => {
  const database = makeDatabase([{ jti: 'session-id', user_id: 'user-id' }])
  const active = await findActiveSession('session-id', 'user-id', database)
  const revoked = await revokeSession('session-id', database)

  assert.equal(active.jti, 'session-id')
  assert.equal(revoked, 1)
  assert.match(database.calls[0].sql, /revoked_at IS NULL/)
  assert.match(database.calls[1].sql, /WHERE jti = \$1/)
})

test('revoga todas as sessões do usuário após troca de senha', async () => {
  const database = makeDatabase()
  const revoked = await revokeAllUserSessions('user-id', database)

  assert.equal(revoked, 1)
  assert.match(database.calls[0].sql, /WHERE user_id = \$1/)
  assert.match(database.calls[0].sql, /revoked_at IS NULL/)
})
