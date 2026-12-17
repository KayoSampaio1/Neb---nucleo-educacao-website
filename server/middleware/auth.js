import { env } from '../config/env.js'
import { AppError } from '../errors/AppError.js'
import { getAuthenticatedUser, validateSessionToken } from '../services/auth.service.js'

export const requireAuth = async (request, response, next) => {
  try {
    const token = request.cookies?.[env.authCookieName]
    if (!token) throw new AppError('Não autenticado.', 401, 'UNAUTHENTICATED')
    if (!env.jwtSecret) throw new AppError('JWT_SECRET não configurado.', 503, 'AUTH_NOT_CONFIGURED')

    const { payload, session } = await validateSessionToken(token)
    request.authUser = await getAuthenticatedUser(payload.sub)
    request.authSession = session
    next()
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return next(new AppError('Não autenticado.', 401, 'UNAUTHENTICATED'))
    }
    next(error)
  }
}

export const requireRole = (...roles) => (request, response, next) => {
  if (!request.authUser || !roles.includes(request.authUser.role)) {
    return next(new AppError('Acesso negado.', 403, 'FORBIDDEN'))
  }
  next()
}
