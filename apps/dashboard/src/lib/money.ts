/** Dinheiro no Dashboard: a API sempre fala em centavos inteiros. */

/** "1.234,5" -> 123450. Vazio ou inválido -> null. */
export function parseBRL(text: string): number | null {
  const clean = text.replace(/[R$\s.]/g, '').replace(',', '.')
  if (!clean) return null
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null
  return Math.round(Number(clean) * 100)
}

/** 123450 -> "1.234,50" (para preencher um campo). */
export function centsToInput(cents: number | null | undefined): string {
  if (cents == null) return ''
  return (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
