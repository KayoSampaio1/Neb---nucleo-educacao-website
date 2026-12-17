import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { env } from '../config/env.js'
import { csrfProtection, issueCsrfToken } from '../middleware/csrf.js'
import { requireAuth } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { authenticate, changeFirstAccessPassword, revokeTokenSession } from '../services/auth.service.js'
import { firstAccessSchema, loginSchema, publicUser } from '../validators/auth.schemas.js'

const router = Router()
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'AUTH_RATE_LIMITED', message: 'Não foi possível concluir a autenticação.' },
})
const firstAccessLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'AUTH_RATE_LIMITED', message: 'Não foi possível concluir a autenticação.' },
})

router.get('/status', (request, response) => {
  response.json({ service: 'neb-auth', status: 'available' })
})

router.get('/csrf', issueCsrfToken)

router.post('/login', loginLimiter, csrfProtection, validate(loginSchema), async (request, response, next) => {
  try {
    const { token, user } = await authenticate(request.body.email, request.body.password)
    response.cookie(env.authCookieName, token, {
      httpOnly: true,
      sameSite: env.cookieSameSite,
      secure: env.cookieSecure,
      path: '/api',
      maxAge: 8 * 60 * 60 * 1000,
    })
    response.json({ user })
  } catch (error) {
    next(error)
  }
})

router.post('/first-access/change-password', firstAccessLimiter, csrfProtection, validate(firstAccessSchema), async (request, response, next) => {
  try {
    const { token, user } = await changeFirstAccessPassword(request.body)
    response.cookie(env.authCookieName, token, {
      httpOnly: true,
      sameSite: env.cookieSameSite,
      secure: env.cookieSecure,
      path: '/api',
      maxAge: 8 * 60 * 60 * 1000,
    })
    response.json({ user })
  } catch (error) {
    next(error)
  }
})

router.get('/me', requireAuth, (request, response) => {
  response.json({ user: publicUser(request.authUser) })
})

router.post('/logout', csrfProtection, async (request, response, next) => {
  let errorToForward = null
  try {
    await revokeTokenSession(request.cookies?.[env.authCookieName])
  } catch (error) {
    errorToForward = error
  }
  response.clearCookie(env.authCookieName, {
    httpOnly: true,
    sameSite: env.cookieSameSite,
    secure: env.cookieSecure,
    path: '/api',
  })
  if (errorToForward) return next(errorToForward)
  response.json({ ok: true })
})

export default router
