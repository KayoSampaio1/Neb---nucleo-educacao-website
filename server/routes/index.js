import { Router } from 'express'
import authRoutes from './auth.routes.js'
import classesRoutes from './classes.routes.js'
import healthRoutes from './health.routes.js'
import secretariaRoutes from './secretaria.routes.js'

const router = Router()

router.use('/health', healthRoutes)
router.use('/auth', authRoutes)
router.use('/classes', classesRoutes)
router.use('/secretaria', secretariaRoutes)

export default router
