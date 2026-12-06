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
  return new StandardSchemaValidationPipe({
    exceptionFactory: (issues) => {
      const fields: Record<string, string> = {};
      for (const issue of issues) {
        const path = (issue.path ?? [])
          .map((s) => (typeof s === 'object' ? String(s.key) : String(s)))
          .join('.');
        fields[path || '_'] ??= issue.message;
      }
      return unprocessable('Revise os campos destacados.', fields);
    },
  });
}
