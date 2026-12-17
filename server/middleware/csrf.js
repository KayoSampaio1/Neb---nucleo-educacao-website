import { randomBytes, timingSafeEqual } from 'node:crypto'
import { AppError } from '../errors/AppError.js'
import { env } from '../config/env.js'

const cookieOptions = {
  httpOnly: false,
  sameSite: env.cookieSameSite,
  secure: env.cookieSecure,
  path: '/api',
}

export const issueCsrfToken = (request, response) => {
  const token = randomBytes(32).toString('hex')
  response.cookie(env.csrfCookieName, token, cookieOptions)
  response.json({ csrfToken: token })
}

export const csrfProtection = (request, response, next) => {
  const cookieToken = request.cookies?.[env.csrfCookieName]
  const headerToken = request.get('x-csrf-token')

  if (!cookieToken || !headerToken || cookieToken.length !== headerToken.length) {
    return next(new AppError('Token CSRF inválido.', 403, 'CSRF_INVALID'))
  }

  if (!timingSafeEqual(Buffer.from(cookieToken), Buffer.from(headerToken))) {
    return next(new AppError('Token CSRF inválido.', 403, 'CSRF_INVALID'))
  }

  next()
}
