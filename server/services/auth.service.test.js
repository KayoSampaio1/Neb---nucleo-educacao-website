import assert from 'node:assert/strict'
import { test } from 'node:test'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { changeFirstAccessPassword } from './auth.service.js'

const secret = 'unit-test-secret'

const makeDatabase = (user) => {
  const calls = []
  const client = {
    async query(sql, params) {
      calls.push({ sql, params })
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 }
      if (sql.includes('INSERT INTO public.auth_sessions')) return { rows: [], rowCount: 1 }
      if (sql.includes('UPDATE public.auth_sessions')) return { rows: [], rowCount: 2 }
      if (sql.startsWith('SELECT')) return { rows: user ? [user] : [], rowCount: user ? 1 : 0 }
      if (sql.includes('SET first_access_attempts')) return { rows: [], rowCount: 1 }
      if (sql.includes('SET password_hash')) {
        return { rows: [{ ...user, first_access: false, first_access_code: null, first_access_expires_at: null, first_access_attempts: 0 }], rowCount: 1 }
      }
      throw new Error('Consulta inesperada no teste.')
    },
    release() {},
  }
  return { calls, connect: async () => client }
}

const makeUser = async (overrides = {}) => ({
  id: '00000000-0000-0000-0000-000000000001',
  name: 'Aluno de teste',
  email: 'aluno.teste@example.com',
  role: 'aluno',
  password_hash: null,
  first_access: true,
  first_access_code: await bcrypt.hash('codigo-provisorio-seguro', 4),
  first_access_expires_at: new Date(Date.now() + 60_000).toISOString(),
  first_access_attempts: 0,
  active: true,
  ...overrides,
})

const input = {
  email: 'aluno.teste@example.com',
  firstAccessCode: 'codigo-provisorio-seguro',
  newPassword: 'Senha-Definitiva-123!',
}

test('troca a senha no primeiro acesso e cria sessão após commit', async () => {
  const database = makeDatabase(await makeUser())
  const result = await changeFirstAccessPassword(input, database, { jwtSecret: secret, jwtExpiresIn: '1h', firstAccessMaxAttempts: 5 })
  const payload = jwt.verify(result.token, secret)

  assert.equal(result.user.first_access, false)
  assert.equal(payload.sub, '00000000-0000-0000-0000-000000000001')
  assert.ok(payload.jti)
  assert.match(database.calls.at(-1).sql, /COMMIT/)
  assert.match(database.calls.find((call) => call.sql.includes('SET password_hash')).sql, /first_access_code = NULL/)
  assert.ok(database.calls.some((call) => call.sql.includes('UPDATE public.auth_sessions')))
  assert.ok(database.calls.some((call) => call.sql.includes('INSERT INTO public.auth_sessions')))
})

test('recusa credencial provisória expirada', async () => {
  const database = makeDatabase(await makeUser({ first_access_expires_at: new Date(Date.now() - 60_000).toISOString() }))
  await assert.rejects(() => changeFirstAccessPassword(input, database, { jwtSecret: secret, jwtExpiresIn: '1h', firstAccessMaxAttempts: 5 }), { code: 'FIRST_ACCESS_INVALID', statusCode: 401 })
  assert.equal(database.calls.some((call) => call.sql.includes('SET password_hash')), false)
})

test('recusa credencial provisória inválida e registra tentativa', async () => {
  const database = makeDatabase(await makeUser())
  await assert.rejects(() => changeFirstAccessPassword({ ...input, firstAccessCode: 'codigo-incorreto' }, database, { jwtSecret: secret, jwtExpiresIn: '1h', firstAccessMaxAttempts: 5 }), { code: 'FIRST_ACCESS_INVALID' })
  assert.equal(database.calls.some((call) => call.sql.includes('SET first_access_attempts')), true)
})

test('impede reutilização após first_access ser concluído', async () => {
  const database = makeDatabase(await makeUser({ first_access: false, first_access_code: null }))
  await assert.rejects(() => changeFirstAccessPassword(input, database, { jwtSecret: secret, jwtExpiresIn: '1h', firstAccessMaxAttempts: 5 }), { code: 'FIRST_ACCESS_INVALID' })
  assert.equal(database.calls.some((call) => call.sql.includes('SET password_hash')), false)
})
