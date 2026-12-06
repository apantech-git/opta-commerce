import mongoose, { Schema } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validateVariants } from '../catalog/products.service.js';
import { isValidCnpj, isValidCpf, parseDocument } from './br.js';
import { slugify } from './schemas.js';
import { TenantScopeError, tenantPlugin } from './tenant.plugin.js';

describe('CPF e CNPJ', () => {
  it('aceita documentos válidos, com ou sem máscara', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(parseDocument('11222333000181')).toEqual({ type: 'cnpj', number: '11222333000181' });
  });
  it('recusa dígito errado e sequências repetidas', () => {
    expect(isValidCpf('529.982.247-24')).toBe(false);
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCnpj('11.222.333/0001-80')).toBe(false);
    expect(parseDocument('123')).toBeNull();
  });
});

describe('slugify', () => {
  it('tira acentos e símbolos', () => {
    expect(slugify('Óculos de Sol — Aviador (Lente Polarizada)')).toBe('oculos-de-sol-aviador-lente-polarizada');
  });
});

describe('validateVariants', () => {
  const options = [
    { name: 'Cor', values: ['Bege', 'Preto'] },
    { name: 'Tamanho', values: ['P'] },
  ];
  const v = (o: Record<string, string>) => ({ options: o, priceCents: 100 });

  it('aceita combinações válidas', () => {
    expect(() => validateVariants(options, [v({ Cor: 'Bege', Tamanho: 'P' }), v({ Cor: 'Preto', Tamanho: 'P' })])).not.toThrow();
  });
  it('recusa valor fora da lista, opção faltando e combinação repetida', () => {
    expect(() => validateVariants(options, [v({ Cor: 'Azul', Tamanho: 'P' })])).toThrow();
    expect(() => validateVariants(options, [v({ Cor: 'Bege' })])).toThrow();
    expect(() => validateVariants(options, [v({ Cor: 'Bege', Tamanho: 'P' }), v({ Cor: 'Bege', Tamanho: 'P' })])).toThrow();
  });
  it('produto sem opções tem exatamente uma variação', () => {
    expect(() => validateVariants([], [v({})])).not.toThrow();
    expect(() => validateVariants([], [v({}), v({})])).toThrow();
  });
});

/** A trava do plugin, contra o Mongo local (`pnpm db:up`). */
describe('tenantPlugin', () => {
  const schema = new Schema({ storeId: { type: Schema.Types.ObjectId, required: true }, name: String });
  schema.plugin(tenantPlugin);
  let conn: mongoose.Connection;
  let Model: mongoose.Model<mongoose.InferSchemaType<typeof schema>>;
  const storeId = new mongoose.Types.ObjectId();

  beforeAll(async () => {
    conn = await mongoose
      .createConnection(`mongodb://localhost:27017/opta_test_plugin_${Date.now()}?replicaSet=rs0&directConnection=true`)
      .asPromise();
    Model = conn.model('Coisa', schema);
    await Model.create({ storeId, name: 'x' });
  });
  afterAll(async () => {
    await conn?.dropDatabase();
    await conn?.close();
  });

  it('consulta com storeId passa', async () => {
    expect(await Model.countDocuments({ storeId })).toBe(1);
    expect(await Model.findOne({ storeId, name: 'x' })).not.toBeNull();
  });

  it('consulta, atualização, exclusão e agregação sem storeId dão erro', async () => {
    await expect(Model.find({ name: 'x' })).rejects.toThrow(TenantScopeError);
    await expect(Model.findById(new mongoose.Types.ObjectId())).rejects.toThrow(TenantScopeError);
    await expect(Model.updateMany({}, { name: 'y' })).rejects.toThrow(TenantScopeError);
    await expect(Model.deleteOne({ name: 'x' })).rejects.toThrow(TenantScopeError);
    await expect(Model.aggregate([{ $match: { name: 'x' } }])).rejects.toThrow(TenantScopeError);
  });

  it('a exceção explícita crossTenant funciona', async () => {
    expect(await Model.find({ name: 'x' }).setOptions({ crossTenant: true })).toHaveLength(1);
  });
});
