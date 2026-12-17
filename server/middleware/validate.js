export const validate = (schema, source = 'body') => (request, response, next) => {
  const result = schema.safeParse(request[source])

  if (!result.success) {
    return response.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Dados inválidos.',
      details: result.error.flatten().fieldErrors,
    })
  }

  request[source] = result.data
  next()
}
