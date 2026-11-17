import { describe, expect, it } from 'vitest'
import { newPasswordSchema, resetPasswordSchema } from './passwordRecoverySchema'

describe('new password policy', () => {
  it.each(['Ab1!abc', 'lowercase42!', 'UPPERCASE42!', 'NoDigitsHere!', 'NoSymbolsHere42'])('rejects %s', password => {
    expect(newPasswordSchema.safeParse(password).success).toBe(false)
  })
  it('preserves spaces and accepts a matching strong password', () => {
    const password = ' Example-Password42! '
    expect(resetPasswordSchema.parse({ password, confirmPassword: password }).password).toBe(password)
  })
})
