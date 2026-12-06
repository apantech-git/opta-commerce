import { AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from '@nestjs/authentication';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, type Model } from 'mongoose';
import type { AuthUser } from '../common/auth-user.js';
import { MEMBERSHIP_MODEL, type Membership } from '../stores/membership.schema.js';
import { USER_MODEL, type User } from '../users/user.schema.js';

/**
 * Lê o `Authorization: Bearer <jwt>` de cada requisição. O token traz o
 * usuário (`sub`) e a loja ativa (`store`); o papel é lido do banco toda vez,
 * então tirar alguém da equipe corta o acesso na hora, sem esperar o token expirar.
 */
@Injectable()
export class JwtAuth extends JwtBearerProvider<AuthUser> {
  constructor(
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    @InjectModel(MEMBERSHIP_MODEL) private readonly memberships: Model<Membership>,
    registry: AuthenticationRegistry,
  ) {
    super({ realm: 'opta' });
    registry.registerProvider(this);
  }

  async validate(claims: JwtClaims): Promise<AuthUser | null> {
    const { sub, store } = claims;
    if (typeof sub !== 'string' || typeof store !== 'string') return null;
    if (!isValidObjectId(sub) || !isValidObjectId(store)) return null;

    const [user, membership] = await Promise.all([
      this.users.findById(sub).lean(),
      this.memberships.findOne({ storeId: store, userId: sub }).lean(),
    ]);
    if (!user || !membership) return null;

    return {
      id: String(user._id),
      email: user.email,
      name: user.name,
      storeId: store,
      role: membership.role,
    };
  }
}
