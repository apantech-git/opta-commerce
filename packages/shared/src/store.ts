/**
 * Endereço das lojas na plataforma: `<slug>.serv.optacommerce.com.br`.
 * O lojista escolhe o slug (no cadastro e depois em Aparência da loja).
 */
export const STORE_DOMAIN = 'serv.optacommerce.com.br';

export const storeHost = (slug: string) => `${slug}.${STORE_DOMAIN}`;

/** Tamanho do nome da loja no endereço. */
export const STORE_SLUG = { min: 2, max: 40 } as const;

/** Depois de trocar o endereço, espera este tempo para trocar de novo (voltar a um antigo pode na hora). */
export const SLUG_COOLDOWN_HOURS = 24;

/**
 * Deixa o que a pessoa digita no formato de endereço enquanto ela escreve:
 * "Óculos da Ana" -> "oculos-da-ana". Mantém um hífen final para não atrapalhar a digitação.
 */
export function typedSlug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-{2,}/g, '-')
    .slice(0, STORE_SLUG.max);
}
