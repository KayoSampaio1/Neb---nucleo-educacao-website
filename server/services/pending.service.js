import { AppError } from '../errors/AppError.js'

export const throwPendingImplementation = () => {
  throw new AppError(
    'Esta operação depende da confirmação do schema e da relação entre public.users e auth.users.',
    501,
    'NOT_IMPLEMENTED',
  )
}
