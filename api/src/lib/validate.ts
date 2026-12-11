import type { z } from 'zod';
import { AdminApiError, RustDeskApiError } from './errors.js';

export function parseRustDesk<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const first = result.error.issues[0];
    const msg = first ? `${first.path.join('.') || 'parámetro'}: ${first.message}` : 'Parámetros inválidos';
    throw new RustDeskApiError(400, msg);
  }
  return result.data;
}

export function parseAdmin<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const first = result.error.issues[0];
    const msg = first ? `${first.path.join('.') || 'campo'}: ${first.message}` : 'Datos de entrada inválidos';
    throw new AdminApiError(101, msg);
  }
  return result.data;
}
