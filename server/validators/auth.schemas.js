import { z } from 'zod'

export const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(200),
})

export const firstAccessSchema = z.object({
  email: z.string().trim().email().max(254),
  firstAccessCode: z.string().min(1).max(200),
  newPassword: z.string()
    .min(12)
    .max(128)
    .regex(/[a-z]/, 'A senha deve conter letra minúscula.')
    .regex(/[A-Z]/, 'A senha deve conter letra maiúscula.')
    .regex(/[0-9]/, 'A senha deve conter número.')
    .regex(/[^A-Za-z0-9]/, 'A senha deve conter símbolo.'),
  confirmPassword: z.string().min(1).max(128),
}).superRefine((data, context) => {
  if (data.newPassword !== data.confirmPassword) {
    context.addIssue({
      code: 'custom',
      path: ['confirmPassword'],
      message: 'As senhas não coincidem.',
    })
  }
})

export const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  first_access: user.first_access,
  active: user.active,
})
