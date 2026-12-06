import { Policy } from '@nestjs/authorization';
import type { AuthUser } from './auth-user.js';

/**
 * Papéis do MVP:
 * - `owner` (dono): acesso total à loja.
 * - `staff` (atendimento e expedição): catálogo, estoque e, depois, pedidos.
 *   Não mexe nos dados da loja, na equipe nem no financeiro.
 */
@Policy()
export class StorePolicy {
  /** Dados da loja, equipe, financeiro. */
  manage(user: AuthUser | null) {
    return user?.role === 'owner';
  }

  /** Operação do dia a dia: produtos, categorias, estoque, imagens. */
  operate(user: AuthUser | null) {
    return user?.role === 'owner' || user?.role === 'staff';
  }
}
