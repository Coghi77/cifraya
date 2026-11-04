import { z } from 'zod';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Fecha inválida');
export const purchaseDates = z.object({ dateFrom: day.optional(), dateTo: day.optional() })
  .refine(value => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo, 'La fecha inicial debe ser anterior a la final.');

// Costa Rica stays at UTC-6. Include the entire final local calendar day.
export function purchaseDateWhere(input: { dateFrom?: string; dateTo?: string }) {
  if (!input.dateFrom && !input.dateTo) return {};
  return { createdAt: {
    ...(input.dateFrom ? { gte: new Date(input.dateFrom + 'T00:00:00-06:00') } : {}),
    ...(input.dateTo ? { lt: new Date(new Date(input.dateTo + 'T00:00:00-06:00').getTime() + 86400000) } : {}),
  } };
}
