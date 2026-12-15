import { PasswordHasher, TokenService } from '@nestjs/authentication';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model } from 'mongoose';
import { apiError, conflict, isDuplicateKey, notFound } from '../common/errors.js';
import { oid } from '../common/schemas.js';
import { USER_MODEL, type User } from '../users/user.schema.js';
import { MEMBERSHIP_MODEL, type Membership, type Role } from './membership.schema.js';
import { SLUG_COOLDOWN_HOURS } from '@opta/shared';
import { STORE_MODEL, RESERVED_SLUGS, type Store } from './store.schema.js';
import { storeSlug } from './stores.dto.js';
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

  /**
   * Endereço livre: nenhuma loja usa agora nem usou antes (o antigo redireciona
   * para o novo, então não pode ir para outra loja). `storeId` ignora a própria loja.
   */
  async isSlugAvailable(slug: string, storeId?: string, session?: ClientSession) {
    if (RESERVED_SLUGS.has(slug)) return false;
    const filter = { $or: [{ slug }, { previousSlugs: slug }], ...(storeId && { _id: { $ne: oid(storeId) } }) };
    return !(await this.stores.exists(filter).session(session ?? null));
  }

  /** Para o painel: o endereço digitado serve para esta loja? */
  async checkSlug(storeId: string, raw: string) {
    const parsed = storeSlug.safeParse(raw);
    if (!parsed.success) return { slug: raw, available: false, current: false, reason: parsed.error.issues[0]?.message ?? 'Endereço inválido.' };
    const store = await this.get(storeId);
    if (store.slug === parsed.data) return { slug: parsed.data, available: true, current: true };
    const available = await this.isSlugAvailable(parsed.data, storeId);
    return { slug: parsed.data, available, current: false, ...(!available && { reason: 'Esse endereço já está em uso.' }) };
  }

  /**
   * Troca o endereço da loja. O anterior fica guardado e redireciona para o novo.
   * Entre uma troca e outra há um intervalo (cada endereço novo pede um certificado
   * HTTPS, e há limite semanal); voltar a um endereço antigo da própria loja pode a qualquer hora.
   */
  async changeSlug(storeId: string, slug: string): Promise<Store> {
    const store = await this.get(storeId);
    if (store.slug === slug) return store;
    const previous = store.previousSlugs ?? [];
    const goingBack = previous.includes(slug);
    const wait = SLUG_COOLDOWN_HOURS * 3_600_000 - (Date.now() - (store.slugChangedAt?.getTime() ?? 0));
    if (!goingBack && wait > 0) {
      const hours = Math.ceil(wait / 3_600_000);
      const message = `Você trocou o endereço há pouco. Poderá trocar de novo em ${hours} ${hours === 1 ? 'hora' : 'horas'}.`;
      throw apiError(HttpStatus.TOO_MANY_REQUESTS, 'SLUG_COOLDOWN', message, { slug: message });
    }
    const taken = () => conflict('SLUG_TAKEN', 'Esse endereço já está em uso.', { slug: 'Esse endereço já está em uso.' });
    if (!(await this.isSlugAvailable(slug, storeId))) throw taken();
    const history = [store.slug, ...previous.filter((s) => s !== slug && s !== store.slug)].slice(0, 10);
    try {
      const updated = await this.stores
        .findOneAndUpdate(
          { _id: storeId, slug: store.slug },
          { $set: { slug, previousSlugs: history, slugChangedAt: goingBack ? store.slugChangedAt : new Date() } },
          { returnDocument: 'after' },
        )
        .lean();
      if (!updated) throw conflict('SLUG_CHANGED', 'O endereço da loja mudou em outra janela. Recarregue a página.');
      return updated as Store;
    } catch (err) {
      if (isDuplicateKey(err)) throw taken();
      throw err;
    }
  }

  /** Cria a loja e o dono (dentro da transação de quem chama). */
  async createWithOwner(input: { name: string; slug: string }, ownerId: string, session: ClientSession) {
    const taken = () => conflict('SLUG_TAKEN', 'Esse endereço de loja já está em uso.', { 'store.slug': 'Já está em uso.' });
    // Endereço antigo de outra loja continua reservado (ele redireciona para ela).
    if (await this.stores.exists({ previousSlugs: input.slug }).session(session)) throw taken();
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
    const set: Record<string, unknown> = {};
    const unset: Record<string, 1> = {};
    // `null` apaga o campo; `undefined` (não enviado) não mexe.
    for (const [key, value] of Object.entries(rest)) {
      if (value === null) unset[key] = 1;
      else if (value !== undefined) set[key] = value;
    }
    if (document === null) unset.document = unset.documentType = 1;
    else if (document) {
      set.document = document.number;
      set.documentType = document.type;
    }
    const store = await this.stores
      .findByIdAndUpdate(storeId, { $set: set, $unset: unset }, { returnDocument: 'after' })
      .lean();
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
    const created = !user;
    if (!user) {
      if (!dto.password) {
        throw apiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', 'Defina uma senha provisória.', {
          password: 'Obrigatória para quem ainda não tem conta.',
        });
      }
      const doc = await this.users.create({
        email: dto.email,
        name: dto.name,
        passwordHash: await this.hasher.hash(dto.password),
      });
      user = doc.toObject();
    }
    try {
      await this.memberships.create({ storeId: oid(storeId), userId: user._id, role: dto.role });
    } catch (err) {
      if (isDuplicateKey(err)) throw conflict('ALREADY_MEMBER', 'Essa pessoa já faz parte da equipe.');
      throw err;
    }
    // `created`: a conta é nova e entra com a senha provisória (o painel mostra os dados de acesso).
    return { userId: String(user._id), name: user.name, email: user.email, role: dto.role, created };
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
