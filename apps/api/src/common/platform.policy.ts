import { Policy } from '@nestjs/authorization';
import type { AuthUser } from './auth-user.js';

/** Administração da plataforma (equipe da Opta): todas as lojas, só leitura e suspensão. */
@Policy()
export class PlatformPolicy {
  admin(user: AuthUser | null) {
    return user?.platform === true;
  }
}
