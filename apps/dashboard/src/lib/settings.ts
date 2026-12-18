import { api } from './api.ts'
import { changed } from './notifications.ts'
import type { Role } from './auth.ts'

/** Configurações: dados da loja e equipe. */

export type StoreAddress = {
  zip: string
  street: string
  number: string
  complement?: string
  district: string
  city: string
  state: string
}

export type StoreInfo = {
  id: string
  name: string
  slug: string
  legalName: string | null
  documentType: 'cpf' | 'cnpj' | null
  document: string | null
  email: string | null
  phone: string | null
  whatsapp: string | null
  address: StoreAddress | null
}

/** Texto vazio apaga o campo na loja; `address: null` apaga o endereço. */
export type StoreUpdate = {
  name: string
  legalName: string
  document: string
  email: string
  phone: string
  whatsapp: string
  address: StoreAddress | null
}

export type Member = { userId: string; name: string; email: string; role: Role; since: string }

export const getStore = () => api<StoreInfo>('/store')
/** Só os campos enviados mudam (a aba Pagamentos manda apenas os que faltam). */
export const saveStore = (body: Partial<StoreUpdate>) => changed(api<StoreInfo>('/store', { method: 'PATCH', body }))

export const listMembers = () => api<Member[]>('/store/members')
export const addMember = (body: { name: string; email: string; role: Role; password?: string }) =>
  api<Omit<Member, 'since'> & { created: boolean }>('/store/members', { method: 'POST', body })
export const changeRole = (userId: string, role: Role) =>
  api<{ userId: string; role: Role }>(`/store/members/${userId}`, { method: 'PATCH', body: { role } })
export const removeMember = (userId: string) => api<void>(`/store/members/${userId}`, { method: 'DELETE' })

export const roleInfo: Record<Role, { label: string; hint: string }> = {
  owner: { label: 'Dono(a)', hint: 'Acesso total, com financeiro, aparência da loja, configurações e equipe.' },
  staff: {
    label: 'Equipe',
    hint: 'O dia a dia: pedidos, produtos, estoque, clientes e cupons. Não vê o financeiro nem as configurações.',
  },
}

// ---------- Máscaras (o que vai para a API são só os dígitos) ----------

export const digits = (v: string) => v.replace(/\D/g, '')

export function maskPhone(v: string) {
  const d = digits(v).slice(0, 11)
  if (d.length <= 2) return d
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  const mid = d.length === 11 ? 7 : 6
  return `(${d.slice(0, 2)}) ${d.slice(2, mid)}-${d.slice(mid)}`
}

export function maskDocument(v: string) {
  const d = digits(v).slice(0, 14)
  if (d.length <= 11) {
    return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2')
  }
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d{1,2})$/, '$1-$2')
}

export function maskZip(v: string) {
  const d = digits(v).slice(0, 8)
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d
}

/** Rua, bairro, cidade e UF pelo CEP (ViaCEP); `null` se o CEP não existe ou a consulta falhou. */
export async function lookupZip(zip: string): Promise<Pick<StoreAddress, 'street' | 'district' | 'city' | 'state'> | null> {
  try {
    const res = await fetch(`https://viacep.com.br/ws/${digits(zip)}/json/`)
    if (!res.ok) return null
    const data = await res.json()
    if (data.erro) return null
    return { street: data.logradouro ?? '', district: data.bairro ?? '', city: data.localidade ?? '', state: data.uf ?? '' }
  } catch {
    return null
  }
}

/** Senha provisória legível (sem 0/O, 1/l), para o dono passar à pessoa. */
export function tempPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

// ---------- Pagamentos (conta de recebimento no Asaas) ----------

export type MissingField = 'document' | 'email' | 'whatsapp' | 'address'

export type StepStatus = 'PENDING' | 'AWAITING_APPROVAL' | 'APPROVED' | 'REJECTED'
export type CompanyType = 'MEI' | 'LIMITED' | 'INDIVIDUAL' | 'ASSOCIATION'

export type PaymentsInfo = {
  available: boolean
  sandbox: boolean
  documentType: 'cpf' | 'cnpj' | null
  missing: string[]
  /** Os mesmos campos de `missing`, pela chave (para preencher na própria aba Pagamentos). */
  missingFields: MissingField[]
  account: null | {
    status: { commercialInfo: StepStatus; bankAccountInfo: StepStatus; documentation: StepStatus; general: StepStatus }
    ready: boolean
    email: string | null
    activatedAt: string | null
    checkedAt: string | null
  }
}

export const getPayments = () => api<PaymentsInfo>('/store/payments')
export const activatePayments = (body: { incomeCents: number; companyType?: CompanyType; birthDate?: string }) =>
  changed(api<PaymentsInfo>('/store/payments', { method: 'POST', body }))
export const refreshPayments = () => changed(api<PaymentsInfo>('/store/payments/refresh', { method: 'POST' }))
export const approveSandbox = () => changed(api<PaymentsInfo>('/store/payments/sandbox-approve', { method: 'POST' }))

export const companyTypes: { value: CompanyType; label: string }[] = [
  { value: 'MEI', label: 'MEI' },
  { value: 'LIMITED', label: 'Ltda.' },
  { value: 'INDIVIDUAL', label: 'Individual' },
  { value: 'ASSOCIATION', label: 'Associação' },
]

export const stepLabel: Record<StepStatus, string> = {
  PENDING: 'Falta enviar',
  AWAITING_APPROVAL: 'Em análise',
  APPROVED: 'Aprovado',
  REJECTED: 'Recusado',
}
