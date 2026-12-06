import type { Role } from '../stores/membership.schema.js';

/**
 * Quem está chamando a API, já resolvido pelo token: o usuário, a loja ativa
 * (claim `store` do token) e o papel dele nessa loja (lido do banco a cada
 * requisição, para que uma remoção da equipe valha na hora).
 */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  storeId: string;
  role: Role;
}
