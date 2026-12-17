import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { stdin as input, stdout as output, stderr } from 'node:process'
import bcrypt from 'bcryptjs'
import { env } from '../server/config/env.js'
import { getPool } from '../server/db/pool.js'

output.setDefaultEncoding('utf8')
stderr.setDefaultEncoding('utf8')

const RECOVERY_CONFIRMATION = 'RECUPERAR ADMIN'
const EXPIRATION_HOURS = 24
const BCRYPT_ROUNDS = 12

const abort = (message) => {
  const error = new Error(message)
  error.recoveryAbort = true
  throw error
}

const promptForInput = async (question) => {
  const readline = createInterface({ input, output })
  try {
    return (await readline.question(question)).trim()
  } finally {
    readline.close()
  }
}

const recoverAdminFirstAccess = async () => {
  if (process.argv.length !== 2) {
    abort('Este procedimento n\u00e3o aceita argumentos adicionais.')
  }

  if (!input.isTTY || !output.isTTY) {
    abort('Este procedimento s\u00f3 pode ser executado em um terminal interativo.')
  }

  const targetEmail = await promptForInput('E-mail exato do administrador: ')
  if (!targetEmail) abort('O e-mail do administrador \u00e9 obrigat\u00f3rio.')

  const confirmation = await promptForInput(`Digite "${RECOVERY_CONFIRMATION}" para confirmar: `)
  if (confirmation !== RECOVERY_CONFIRMATION) {
    abort('Recupera\u00e7\u00e3o cancelada: confirma\u00e7\u00e3o inv\u00e1lida.')
  }

  const database = getPool()
  const client = await database.connect()
  let transactionOpen = false
  let commitCompleted = false
  let recoveryError = null
  let poolCloseError = null
  let provisionalCredential = null
  let expiresAt = null

  try {
    await client.query('BEGIN')
    transactionOpen = true

    const target = await client.query(
      `SELECT id, role, active, first_access
       FROM public.users
       WHERE role = 'admin' AND lower(email) = lower($1)
       FOR UPDATE`,
      [targetEmail],
    )

    if (target.rowCount !== 1) {
      abort('Recupera\u00e7\u00e3o cancelada: administrador inexistente ou amb\u00edguo.')
    }

    const admin = target.rows[0]
    if (!admin.active || !admin.first_access) {
      abort('Recupera\u00e7\u00e3o cancelada: o administrador n\u00e3o est\u00e1 eleg\u00edvel para primeiro acesso.')
    }

    provisionalCredential = randomBytes(32).toString('base64url')
    const provisionalHash = await bcrypt.hash(provisionalCredential, BCRYPT_ROUNDS)
    expiresAt = new Date(Date.now() + EXPIRATION_HOURS * 60 * 60 * 1000)

    const updated = await client.query(
      `UPDATE public.users
       SET first_access_code = $1,
           first_access_expires_at = $2,
           first_access_attempts = 0,
           first_access = true
       WHERE id = $3
         AND role = 'admin'
         AND active = true
         AND first_access = true
       RETURNING id`,
      [provisionalHash, expiresAt, admin.id],
    )

    if (updated.rowCount !== 1) {
      abort('Recupera\u00e7\u00e3o cancelada: o administrador n\u00e3o p\u00f4de ser atualizado com seguran\u00e7a.')
    }

    await client.query('COMMIT')
    commitCompleted = true
    transactionOpen = false
  } catch (error) {
    recoveryError = error
    if (transactionOpen && !commitCompleted) {
      try {
        await client.query('ROLLBACK')
        transactionOpen = false
      } catch (rollbackError) {
        recoveryError.rollbackFailure = true
        recoveryError.transactionStateUncertain = true
        recoveryError.rollbackError = rollbackError
      }
    }
  } finally {
    client.release()
    try {
      await database.end()
    } catch (error) {
      poolCloseError = error
    }
  }

  if (recoveryError) {
    throw recoveryError
  }

  if (!commitCompleted || !provisionalCredential || !expiresAt) {
    throw new Error('Recupera\u00e7\u00e3o n\u00e3o confirmada.')
  }

  process.stdout.write('\nCredencial provis\u00f3ria gerada. Ela ser\u00e1 exibida uma \u00fanica vez:\n')
  process.stdout.write(`${provisionalCredential}\n`)
  process.stdout.write(`Validade: ${expiresAt.toISOString()}\n`)

  if (poolCloseError) {
    process.stderr.write('Aviso: a recupera\u00e7\u00e3o foi confirmada, mas o encerramento da conex\u00e3o local falhou.\n')
  }
}

recoverAdminFirstAccess().catch((error) => {
  if (error.rollbackFailure || error.transactionStateUncertain) {
    stderr.write('Recupera\u00e7\u00e3o n\u00e3o conclu\u00edda. O ROLLBACK falhou; verifique o estado da transa\u00e7\u00e3o antes de tentar novamente.\n')
  } else {
    stderr.write('Recupera\u00e7\u00e3o n\u00e3o conclu\u00edda. Nenhuma altera\u00e7\u00e3o foi confirmada.\n')
  }
  process.exitCode = 1
})
