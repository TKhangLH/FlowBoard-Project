import { z } from 'zod';

const uuid = z.string().uuid().transform(value => value.toLowerCase());

export const activityCardParamsSchema = z.object({
  cardId: uuid,
}).strict();

export const activityQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

