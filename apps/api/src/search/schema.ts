import { z } from 'zod';

const positiveInteger = (max: number, fallback: string) => z.string().regex(/^[1-9][0-9]*$/)
  .default(fallback).transform(Number).pipe(z.number().int().min(1).max(max));

export const searchQuerySchema = z.object({
  q: z.string().max(1000).transform(value => value.trim().normalize('NFC'))
    .refine(value => !value.includes('\0') && [...value].length >= 2 && [...value].length <= 100),
  type: z.enum(['all', 'board', 'card']).default('all'),
  boardId: z.string().uuid().optional(),
  page: positiveInteger(2147483647, '1'),
  limit: positiveInteger(50, '20'),
}).strict().refine(value => (value.page - 1) * value.limit <= 2147483647, { path: ['page'] });
