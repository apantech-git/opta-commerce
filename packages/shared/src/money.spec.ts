import { describe, expect, it } from 'vitest';
import { formatBRL, platformFee } from './money.js';

describe('platformFee', () => {
  it('calcula 2% do bruto em centavos', () => {
    expect(platformFee(10000)).toBe(200);
    expect(platformFee(12990)).toBe(260);
  });

  it('rejeita valores inválidos', () => {
    expect(() => platformFee(-1)).toThrow(RangeError);
    expect(() => platformFee(10.5)).toThrow(RangeError);
  });
});

describe('formatBRL', () => {
  it('formata em reais', () => {
    expect(formatBRL(12990).replace(/\s/g, ' ')).toBe('R$ 129,90');
  });
});
