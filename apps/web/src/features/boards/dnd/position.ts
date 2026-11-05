import { z } from 'zod'

// Matches the server allocator's accepted Base62 keys. Never allocate keys here.
export const serverPositionSchema = z.string().refine(value => {
  if (!/^[a-z][0-9A-Za-z]+$/.test(value)) return false
  return value.length >= value.charCodeAt(0) - 97 + 2
})
