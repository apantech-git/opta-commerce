/**
 * Valores monetários são sempre inteiros em centavos (BRL) para evitar
 * erros de ponto flutuante. Ex.: R$ 129,90 => 12990.
 */
export type Cents = number;

/** Taxa da plataforma Opta: 2% sobre o valor bruto do pedido. */
export const PLATFORM_FEE_RATE = 0.02;

/** Comissão da plataforma em centavos, arredondada para o centavo mais próximo. */
export function platformFee(grossCents: Cents): Cents {
  if (!Number.isInteger(grossCents) || grossCents < 0) {
    throw new RangeError('grossCents deve ser um inteiro >= 0');
  }
  return Math.round(grossCents * PLATFORM_FEE_RATE);
}

export function formatBRL(cents: Cents): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    cents / 100,
  );
}
