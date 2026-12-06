/**
 * Dados de exemplo da tela Início, enquanto a API não tem pedidos e produtos.
 * Valores sempre em centavos (Cents), como no resto do projeto.
 */
import type { Cents } from '@opta/shared'

/** Receita por dia nos últimos 30 dias, em centavos, e a fração paga em Pix. */
export const dailySales: { cents: Cents; orders: number; pixShare: number }[] = [
  42000, 51000, 38000, 69000, 72000, 88000, 95000, 46000, 53000, 61000, 58000, 64000, 79000, 102000,
  41000, 48000, 56000, 60000, 72000, 81000, 93000, 39000, 45000, 52000, 61000, 70000, 68000, 54000,
  47000, 56000,
].map((cents, i) => ({
  cents,
  orders: Math.max(2, Math.round(cents / 12700)),
  pixShare: 0.5 + (i % 5) * 0.04,
}))

export const asaasFeesCents: Cents = 48690

export const visits = { total: 4812, conversion: '3,1%' }

export type OrderStatus = 'Pago' | 'Separando' | 'Enviado' | 'Aguardando Pix'

export const recentOrders: {
  id: string
  name: string
  when: string
  pay: string
  status: OrderStatus
  total: Cents
}[] = [
  { id: '#1048', name: 'Camila Ribeiro', when: 'há 12 min', pay: 'Pix', status: 'Pago', total: 18990 },
  { id: '#1047', name: 'Rafael Moura', when: 'há 40 min', pay: 'Cartão 3x', status: 'Separando', total: 34250 },
  { id: '#1046', name: 'Juliana Prado', when: 'há 1 h', pay: 'Pix', status: 'Aguardando Pix', total: 9600 },
  { id: '#1045', name: 'Bruno Teixeira', when: 'hoje, 10:14', pay: 'Cartão', status: 'Enviado', total: 12840 },
  { id: '#1044', name: 'Larissa Gomes', when: 'hoje, 09:02', pay: 'Pix', status: 'Enviado', total: 21470 },
]

export const lowStock = [
  { name: 'Óculos de sol Aviador Clássico', variant: 'Dourado / lente verde · mínimo 10', qty: 3, min: 10 },
  { name: 'Armação Redonda Vintage', variant: 'Tartaruga · mínimo 8', qty: 4, min: 8 },
  { name: 'Óculos de sol Gatinho Retrô', variant: 'Preto · mínimo 5', qty: 2, min: 5 },
  { name: 'Estojo rígido com flanela', variant: 'Preto · mínimo 6', qty: 9, min: 6 },
]

export const topProducts: { name: string; units: number; revenue: Cents }[] = [
  { name: 'Óculos de sol Aviador Clássico', units: 48, revenue: 331200 },
  { name: 'Óculos de sol Gatinho Retrô', units: 21, revenue: 291900 },
  { name: 'Armação Redonda Vintage', units: 17, revenue: 253300 },
  { name: 'Estojo rígido com flanela', units: 30, revenue: 207000 },
]

export const shipToday = { total: 7, labeled: 3 }
