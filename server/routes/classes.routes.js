import { Router } from 'express'
import { throwPendingImplementation } from '../services/pending.service.js'

const router = Router()

router.get('/', (request, response, next) => {
  try {
    throwPendingImplementation()
  } catch (error) {
    next(error)
  }
})

export default router
