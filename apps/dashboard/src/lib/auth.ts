/**
 * Login do lojista.
 *
 * PROVISÓRIO: a API ainda não tem o módulo de autenticação (próximo passo do plano).
 * Por enquanto aceita qualquer e-mail válido com senha de 8+ caracteres, para a tela
 * poder ser usada. Quando existir `POST /v1/auth/login`, troque o corpo de `login()`
 * pela chamada real e mantenha a mesma assinatura e mensagens de erro.
 */
export class LoginError extends Error {}

export async function login(email: string, password: string, _remember: boolean): Promise<void> {
  await new Promise((r) => setTimeout(r, 900))
  if (password.length < 8) {
    throw new LoginError('E-mail ou senha incorretos.')
  }
  void email
}
