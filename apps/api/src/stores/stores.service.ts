import { PasswordHasher, TokenService } from '@nestjs/authentication';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model } from 'mongoose';
import { apiError, conflict, isDuplicateKey, notFound } from '../common/errors.js';
import { oid } from '../common/schemas.js';
import { USER_MODEL, type User } from '../users/user.schema.js';
import { MEMBERSHIP_MODEL, type Membership, type Role } from './membership.schema.js';
import { STORE_MODEL, RESERVED_SLUGS, type Store } from './store.schema.js';
import type { AddMemberDto, UpdateStoreDto } from './stores.dto.js';

@Injectable()
export class StoresService {
  constructor(
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    @InjectModel(MEMBERSHIP_MODEL) private readonly memberships: Model<Membership>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenService,
  ) {}

  async isSlugAvailable(slug: string) {
    if (RESERVED_SLUGS.has(slug)) return false;
    return !(await this.stores.exists({ slug }));
  }

  /** Cria a loja e o dono (dentro da transação de quem chama). */
  async createWithOwner(input: { name: string; slug: string }, ownerId: string, session: ClientSession) {
    try {
      const [store] = await this.stores.create([{ name: input.name, slug: input.slug }], { session });
      await this.memberships.create([{ storeId: store._id, userId: oid(ownerId), role: 'owner' }], { session });
      return store.toObject() as Store;
    } catch (err) {
      if (isDuplicateKey(err)) {
        throw conflict('SLUG_TAKEN', 'Esse endereço de loja já está em uso.', { 'store.slug': 'Já está em uso.' });
      }
      throw err;
    }
  }

  async get(storeId: string): Promise<Store> {
    const store = await this.stores.findById(storeId).lean();
    if (!store) throw notFound('Loja não encontrada.');
    return store as Store;
  }

  async update(storeId: string, dto: UpdateStoreDto): Promise<Store> {
    const { document, ...rest } = dto;
    const set: Record<string, unknown> = { ...rest };
    if (document) {
      set.document = document.number;
      set.documentType = document.type;
    }
    const store = await this.stores.findByIdAndUpdate(storeId, { $set: set }, { returnDocument: 'after' }).lean();
    if (!store) throw notFound('Loja não encontrada.');
    return store as Store;
  }

  /** Lojas a que o usuário tem acesso (leitura do próprio usuário, por isso cruza lojas). */
  async storesOfUser(userId: string) {
    const ms = await this.memberships
      .find({ userId })
      .setOptions({ crossTenant: true })
      .lean();
    const stores = await this.stores
      .find({ _id: { $in: ms.map((m) => m.storeId) } })
      .select('name slug status')
      .lean();
    const byId = new Map(stores.map((s) => [String(s._id), s]));
    return ms
      .map((m) => {
        const s = byId.get(String(m.storeId));
        return s && { id: String(s._id), name: s.name, slug: s.slug, status: s.status, role: m.role };
      })
      .filter((s) => !!s);
  }

  async roleIn(storeId: string, userId: string): Promise<Role | null> {
    const m = await this.memberships.findOne({ storeId, userId }).lean();
    return m?.role ?? null;
  }

  // ---------- Equipe ----------

  async listMembers(storeId: string) {
    const ms = await this.memberships.find({ storeId }).sort({ createdAt: 1 }).lean();
    const users = await this.users.find({ _id: { $in: ms.map((m) => m.userId) } }).lean();
    const byId = new Map(users.map((u) => [String(u._id), u]));
    return ms.map((m) => {
      const u = byId.get(String(m.userId));
      return {
        userId: String(m.userId),
        name: u?.name ?? '',
        email: u?.email ?? '',
        role: m.role,
        since: m.createdAt,
      };
    });
  }

  async addMember(storeId: string, dto: AddMemberDto) {
    let user = await this.users.findOne({ email: dto.email }).lean();
    if (!user) {
      if (!dto.password) {
        throw apiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', 'Defina uma senha provisória.', {
          password: 'Obrigatória para quem ainda não tem conta.',
        });
      }
      const created = await this.users.create({
        email: dto.email,
        name: dto.name,
        passwordHash: await this.hasher.hash(dto.password),
      });
      user = created.toObject();
    }
    try {
      await this.memberships.create({ storeId: oid(storeId), userId: user._id, role: dto.role });
    } catch (err) {
      if (isDuplicateKey(err)) throw conflict('ALREADY_MEMBER', 'Essa pessoa já faz parte da equipe.');
      throw err;
    }
    return { userId: String(user._id), name: user.name, email: user.email, role: dto.role };
  }

  async updateMember(storeId: string, userId: string, role: Role) {
    if (role !== 'owner') await this.assertNotLastOwner(storeId, userId);
    const m = await this.memberships.findOneAndUpdate({ storeId, userId }, { $set: { role } }, { returnDocument: 'after' }).lean();
    if (!m) throw notFound('Membro não encontrado.');
    return { userId, role: m.role };
  }

  async removeMember(storeId: string, userId: string) {
    await this.assertNotLastOwner(storeId, userId);
    const res = await this.memberships.deleteOne({ storeId, userId });
    if (res.deletedCount === 0) throw notFound('Membro não encontrado.');
    // Encerra as sessões da pessoa (o acesso a esta loja já cai na próxima requisição).
    await this.tokens.revokeAll(userId);
  }

  private async assertNotLastOwner(storeId: string, userId: string) {
    const target = await this.memberships.findOne({ storeId, userId }).lean();
    if (target?.role !== 'owner') return;
    const owners = await this.memberships.countDocuments({ storeId, role: 'owner' });
    if (owners <= 1) {
      throw conflict('LAST_OWNER', 'A loja precisa de pelo menos um dono.');
    }
  }
}
