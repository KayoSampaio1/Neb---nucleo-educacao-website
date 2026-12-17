export const notFoundHandler = (request, response) => {
  response.status(404).json({
    error: 'ROUTE_NOT_FOUND',
    message: 'Rota não encontrada.',
  })
}

export const errorHandler = (error, request, response, next) => {
  const statusCode = error.statusCode || (error.code === 'DATABASE_NOT_CONFIGURED' ? 503 : 500)
  const code = error.code || 'INTERNAL_ERROR'

  if (statusCode >= 500) console.error(`[${request.method} ${request.originalUrl}] ${code}`)

  response.status(statusCode).json({
    error: code,
    message: statusCode >= 500 ? 'Erro interno do servidor.' : error.message,
  })
}
