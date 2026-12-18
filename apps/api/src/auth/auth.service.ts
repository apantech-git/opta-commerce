import { PasswordHasher, TokenService } from '@nestjs/authentication';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import type { Connection, Model } from 'mongoose';
import type { AuthUser } from '../common/auth-user.js';
import { apiError, conflict, isDuplicateKey } from '../common/errors.js';
import { toStoreDto } from '../stores/stores.dto.js';
import { StoresService } from '../stores/stores.service.js';
import { USER_MODEL, type User } from '../users/user.schema.js';
import type { ChangePasswordDto, LoginDto, SignupDto } from './auth.dto.js';

const invalidCredentials = () =>
  apiError(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');

/**
 * Claims de sessão que viajam no token: a loja ativa e se é para lembrar o
 * aparelho. `platform`: sessão da administração da Opta (sem loja).
 */
export interface SessionClaims {
  store: string;
  remember: boolean;
  platform?: boolean;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    @InjectConnection() private readonly connection: Connection,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenService,
    private readonly stores: StoresService,
  ) {}

  async login(dto: LoginDto) {
    const found = await this.users.findOne({ email: dto.email }).select('+passwordHash').lean();
    // verify() roda mesmo sem usuário (hash falso): o tempo de resposta não revela e-mails cadastrados.
    const ok = await this.hasher.verify(dto.password, found?.passwordHash);
    if (!ok || !found) throw invalidCredentials();

    const userId = String(found._id);
    // Equipe da Opta entra na administração da plataforma, não numa loja.
    if (found.platformRole === 'admin') {
      return this.session(userId, { store: '', remember: dto.remember, platform: true });
    }
    const stores = await this.stores.storesOfUser(userId);
    const store = (dto.storeId && stores.find((s) => s.id === dto.storeId)) || stores[0];
    if (!store) {
      throw apiError(HttpStatus.FORBIDDEN, 'NO_STORE', 'Sua conta não está ligada a nenhuma loja.');
    }
    return this.session(userId, { store: store.id, remember: dto.remember });
  }

  async signup(dto: SignupDto) {
    const { userId, storeId } = await this.createAccount(dto);
    return this.session(userId, { store: storeId, remember: true });
  }

  /** Cria a pessoa e a loja, com ela como dona (uma transação). Usado pelo cadastro e pelo comando create-store. */
  async createAccount(dto: SignupDto) {
    const passwordHash = await this.hasher.hash(dto.password);
    let userId = '';
    let storeId = '';
    try {
      await this.connection.transaction(async (session) => {
        const [user] = await this.users.create([{ email: dto.email, name: dto.name, passwordHash }], { session });
        userId = String(user._id);
        const store = await this.stores.createWithOwner(dto.store, userId, session);
        storeId = String(store._id);
      });
    } catch (err) {
      if (isDuplicateKey(err) && 'email' in (err.keyPattern ?? {})) {
        throw conflict('EMAIL_TAKEN', 'Já existe uma conta com esse e-mail. Entre com ela.', {
          email: 'Já cadastrado.',
        });
      }
      throw err;
    }
    return { userId, storeId };
  }

  /** Emite o par de tokens e monta a resposta de login. */
  private async session(userId: string, claims: SessionClaims) {
    const pair = await this.tokens.issue(userId, { method: 'password', claims: { ...claims } });
    const body = claims.platform ? await this.platformMe(userId, pair) : await this.me(userId, claims.store, pair);
    return { pair, remember: claims.remember, body };
  }

  async me(userId: string, storeId: string, pair?: { accessToken: string; expiresIn: number }) {
    const [user, store, stores] = await Promise.all([
      this.users.findById(userId).lean(),
      this.stores.get(storeId),
      this.stores.storesOfUser(userId),
    ]);
    const role = stores.find((s) => s.id === storeId)?.role;
    return {
      ...(pair && { accessToken: pair.accessToken, expiresIn: pair.expiresIn }),
      user: { id: userId, name: user?.name ?? '', email: user?.email ?? '' },
      store: toStoreDto(store),
      role,
      stores,
    };
  }

  /** Sessão da plataforma: só a pessoa, sem loja. */
  async platformMe(userId: string, pair?: { accessToken: string; expiresIn: number }) {
    const user = await this.users.findById(userId).lean();
    return {
      ...(pair && { accessToken: pair.accessToken, expiresIn: pair.expiresIn }),
      user: { id: userId, name: user?.name ?? '', email: user?.email ?? '' },
      platform: true as const,
    };
  }

  /** O `/auth/me` de quem está logado, na loja ou na plataforma. */
  meOf(user: AuthUser) {
    return user.platform ? this.platformMe(user.id) : this.me(user.id, user.storeId);
  }

  refresh(refreshToken: string) {
    return this.tokens.refresh(refreshToken);
  }

  /** Troca a loja ativa: gira o token de renovação com a nova claim `store`. */
  switchStore(refreshToken: string, user: AuthUser, storeId: string) {
    return this.tokens.refresh(refreshToken, {
      claims: async (current, userId) => {
        if (userId !== user.id) throw invalidCredentials();
        const role = await this.stores.roleIn(storeId, userId);
        if (!role) throw apiError(HttpStatus.FORBIDDEN, 'NOT_A_MEMBER', 'Você não tem acesso a essa loja.');
        return { ...current, store: storeId, platform: false };
      },
    });
  }

  async logout(refreshToken: string | undefined) {
    if (refreshToken) await this.tokens.revoke(refreshToken);
  }

  async updateName(userId: string, name: string) {
    await this.users.updateOne({ _id: userId }, { $set: { name } });
  }

  /** Troca a senha e encerra as outras sessões; devolve um par novo para esta. */
  async changePassword(user: AuthUser, dto: ChangePasswordDto, remember: boolean) {
    const found = await this.users.findById(user.id).select('+passwordHash').lean();
    if (!(await this.hasher.verify(dto.currentPassword, found?.passwordHash))) {
      throw apiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', 'A senha atual está incorreta.', {
        currentPassword: 'Senha incorreta.',
      });
    }
    await this.users.updateOne({ _id: user.id }, { $set: { passwordHash: await this.hasher.hash(dto.newPassword) } });
    await this.tokens.revokeAll(user.id);
    return this.tokens.issue(user.id, { method: 'password', claims: { store: user.storeId, remember, platform: user.platform } });
  }
}
