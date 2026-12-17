import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const migration = readFileSync(new URL('./001_create_auth_sessions.sql', import.meta.url), 'utf8')

test('migration concede somente os privilegios necessarios ao backend', () => {
  assert.match(migration, /GRANT USAGE ON SCHEMA public TO neb_backend;/)
  assert.match(migration, /GRANT SELECT, INSERT, UPDATE ON TABLE public\.auth_sessions TO neb_backend;/)
  assert.doesNotMatch(migration, /GRANT[^;]*DELETE[^;]*auth_sessions/i)
  assert.match(migration, /FOR SELECT/)
  assert.match(migration, /FOR INSERT/)
  assert.match(migration, /FOR UPDATE/)
  assert.doesNotMatch(migration, /FOR ALL/)
  assert.match(migration, /FORCE ROW LEVEL SECURITY/)
  assert.match(migration, /pg_roles.*neb_backend|rolname = 'neb_backend'/s)
})

test('migration valida dependencias e estruturas antes de prosseguir', () => {
  assert.match(migration, /public\.users does not exist/)
  assert.match(migration, /public\.users\.id must have type uuid/)
  assert.match(migration, /incompatible column count/)
  assert.match(migration, /incompatible columns or nullability/)
  assert.match(migration, /incompatible column defaults/)
  assert.match(migration, /PRIMARY KEY \(jti\)/)
  assert.match(migration, /ON DELETE CASCADE/)
  assert.match(migration, /incompatible definition/)
  assert.match(migration, /unexpected RLS policy/)
  assert.doesNotMatch(migration, /CREATE TABLE IF NOT EXISTS/)
  assert.doesNotMatch(migration, /CREATE INDEX IF NOT EXISTS/)
})

test('migration limita as operações do runtime a SELECT, INSERT e UPDATE', () => {
  assert.match(migration, /FOR SELECT TO neb_backend/)
  assert.match(migration, /FOR INSERT TO neb_backend/)
  assert.match(migration, /FOR UPDATE TO neb_backend/)
  assert.match(migration, /GRANT SELECT, INSERT, UPDATE ON TABLE public\.auth_sessions TO neb_backend/)
  assert.doesNotMatch(migration, /FOR DELETE/)
  assert.doesNotMatch(migration, /GRANT[^;]+DELETE[^;]+neb_backend/i)
})
