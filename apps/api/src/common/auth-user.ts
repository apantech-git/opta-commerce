import type { Role } from '../stores/membership.schema.js';

/**
 * Quem está chamando a API, já resolvido pelo token: o usuário, a loja ativa
 * (claim `store` do token) e o papel dele nessa loja (lido do banco a cada
 * requisição, para que uma remoção da equipe valha na hora).
 *
 * Sessão da plataforma (`platform`, equipe da Opta): sem loja (`storeId` vazio)
 * e sem papel, então as rotas de loja recusam; só as de `/admin` aceitam.
 */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  storeId: string;
  role: Role | null;
  platform: boolean;
}
