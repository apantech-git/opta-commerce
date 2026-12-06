import { AuthenticationStorage, type RefreshTokenRecord, type RefreshTokenStore } from '@nestjs/authentication';
import { Injectable, Optional } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { type Collection, type Connection } from 'mongoose';

interface TokenDoc extends Omit<RefreshTokenRecord, 'id'> {
  _id: string;
}
interface RevocationDoc {
  _id: string;
  revokedAt: Date;
  /** Até quando a revogação importa: depois disso a família já expirou. */
  expiresAt: Date;
}

/**
 * Tokens de renovação no MongoDB, no contrato `RefreshTokenStore` do
 * `@nestjs/authentication`. Usa o driver direto (sem Mongoose) porque não
 * pertence a uma loja e precisa de escritas condicionais exatas.
 *
 * - `refresh_tokens`: um documento por token (o `_id` é o hash SHA-256).
 * - `refresh_token_revocations`: famílias revogadas, que valem também para
 *   tokens salvos depois da revogação.
 * Os dois têm índice TTL, então o que expirou some sozinho.
 */
@Injectable()
export class MongoRefreshTokenStore implements RefreshTokenStore {
  private readonly tokens: Collection<TokenDoc>;
  private readonly revocations: Collection<RevocationDoc>;
  private indexes?: Promise<unknown>;

  constructor(
    @InjectConnection() connection: Connection,
    @Optional() storage?: AuthenticationStorage,
  ) {
    this.tokens = connection.collection<TokenDoc>('refresh_tokens');
    this.revocations = connection.collection<RevocationDoc>('refresh_token_revocations');
    storage?.registerSource({ refreshTokens: this });
  }

  private ensureIndexes() {
    this.indexes ??= Promise.all([
      this.tokens.createIndex({ familyExpiresAt: 1 }, { expireAfterSeconds: 0 }),
      this.tokens.createIndex({ familyId: 1 }),
      this.tokens.createIndex({ userId: 1 }),
      this.revocations.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);
    return this.indexes;
  }

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const doc = await this.tokens.findOne({ _id: id });
    if (!doc) return undefined;
    const { _id, ...rest } = doc;
    const record: RefreshTokenRecord = {
      id: _id,
      familyId: rest.familyId,
      userId: rest.userId,
      createdAt: rest.createdAt,
      expiresAt: rest.expiresAt,
      familyExpiresAt: rest.familyExpiresAt,
    };
    if (rest.usedAt) record.usedAt = rest.usedAt;
    if (rest.claims) record.claims = rest.claims;
    return record;
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    await this.ensureIndexes();
    const { id, usedAt, claims, ...rest } = record;
    await this.tokens.insertOne({
      _id: id,
      ...rest,
      ...(usedAt && { usedAt }),
      ...(claims && { claims }),
    });
  }

  /** Uma escrita condicional: dos chamados concorrentes, só um recebe `true`. */
  async markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    const res = await this.tokens.updateOne({ _id: id, usedAt: { $exists: false } }, { $set: { usedAt: at } });
    return res.modifiedCount === 1;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    await this.ensureIndexes();
    // Guarda a revogação até a família expirar de vez (no pior caso, 1 ano).
    const latest = await this.tokens.find({ familyId }).sort({ familyExpiresAt: -1 }).limit(1).next();
    const expiresAt = latest?.familyExpiresAt ?? new Date(Date.now() + 365 * 24 * 3600 * 1000);
    await this.revocations.updateOne(
      { _id: familyId },
      { $setOnInsert: { revokedAt: new Date() }, $max: { expiresAt } },
      { upsert: true },
    );
  }

  async isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    return (await this.revocations.countDocuments({ _id: familyId }, { limit: 1 })) > 0;
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    const families = await this.tokens.distinct('familyId', { userId });
    await Promise.all(families.map((f) => this.revokeRefreshTokenFamily(f)));
  }
}
