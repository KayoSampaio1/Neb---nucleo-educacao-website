import { Router } from 'express'
import { checkDatabase, getHealth } from '../services/health.service.js'

const router = Router()

router.get('/', (request, response) => response.json(getHealth()))

router.get('/database', async (request, response, next) => {
  try {
    response.json(await checkDatabase())
  } catch (error) {
    next(error)
  }
})

export default router
