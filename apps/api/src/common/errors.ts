import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Erro padrão da API: `{ statusCode, code, message, fields? }`.
 * `code` é estável para o front tratar; `message` é para mostrar ao usuário.
 */
export function apiError(
  status: HttpStatus,
  code: string,
  message: string,
  fields?: Record<string, string>,
): HttpException {
  return new HttpException({ statusCode: status, code, message, ...(fields && { fields }) }, status);
}

export const notFound = (message = 'Não encontrado.') =>
  apiError(HttpStatus.NOT_FOUND, 'NOT_FOUND', message);

export const conflict = (code: string, message: string, fields?: Record<string, string>) =>
  apiError(HttpStatus.CONFLICT, code, message, fields);

export const unprocessable = (message: string, fields?: Record<string, string>) =>
  apiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', message, fields);

/** Erro de chave duplicada do MongoDB (índice único). */
export function isDuplicateKey(err: unknown): err is { code: 11000; keyPattern?: Record<string, unknown> } {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11000;
}
