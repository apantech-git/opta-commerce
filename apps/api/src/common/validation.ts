import { StandardSchemaValidationPipe } from '@nestjs/common';
import { z } from 'zod';
import { unprocessable } from './errors.js';

// Mensagens de validação do Zod em português; campo ausente vira um "Obrigatório." simples.
z.config(z.locales.pt());
z.config({ customError: (issue) => (issue.input === undefined ? 'Obrigatório.' : undefined) });

/**
 * Pipe global: valida os parâmetros que declaram `schema` (`@Body({ schema })`)
 * e responde 422 com um mapa `fields` (caminho do campo -> mensagem).
 */
export function createValidationPipe() {
  return new StandardSchemaValidationPipe({ exceptionFactory: invalid });
}

type Issue = { message: string; path?: readonly (PropertyKey | { key: PropertyKey })[] };

function invalid(issues: readonly Issue[]) {
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    const path = (issue.path ?? []).map((s) => (typeof s === 'object' ? String(s.key) : String(s))).join('.');
    fields[path || '_'] ??= issue.message;
  }
  return unprocessable('Revise os campos destacados.', fields);
}

/** Valida dentro de um serviço (ex.: o registro mesclado numa edição) e responde 422 como o pipe. */
export function validate<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const r = schema.safeParse(data);
  if (!r.success) throw invalid(r.error.issues);
  return r.data;
}
