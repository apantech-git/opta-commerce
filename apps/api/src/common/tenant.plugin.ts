import type { PipelineStage, Schema } from 'mongoose';

/**
 * Trava de isolamento entre lojas (multi-tenant).
 *
 * Aplicado a toda coleção que pertence a uma loja: exige `storeId` no
 * documento (indexado) e recusa, com erro, qualquer consulta, atualização ou
 * exclusão cujo filtro não tenha `storeId`, e qualquer agregação cujo primeiro
 * estágio não seja um `$match` por `storeId`. Assim um esquecimento vira um
 * erro na hora, e não um vazamento de dados entre lojas.
 *
 * Mongoose estende os tipos de opção de query com `crossTenant` abaixo.
 */
declare module 'mongoose' {
  interface QueryOptions {
    crossTenant?: boolean;
  }
}

export class TenantScopeError extends Error {
  constructor(op: string, model: string) {
    super(`Consulta "${op}" em ${model} sem storeId: todo acesso a dados de loja precisa filtrar pela loja.`);
    this.name = 'TenantScopeError';
  }
}

const QUERY_OPS = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'findOneAndDelete',
  'findOneAndReplace',
  'updateOne',
  'updateMany',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'countDocuments',
  'distinct',
] as const;

function hasStoreId(filter: Record<string, unknown> | undefined): boolean {
  return !!filter && filter.storeId !== undefined && filter.storeId !== null;
}

export function tenantPlugin(schema: Schema) {
  if (!schema.path('storeId')) {
    throw new Error('tenantPlugin: o schema precisa ter o campo storeId.');
  }

  // O Mongoose aceita uma lista de operações; os tipos dele só não descrevem esse formato.
  schema.pre(QUERY_OPS as unknown as RegExp, function (this: {
    getFilter(): Record<string, unknown>;
    getOptions(): Record<string, unknown>;
    op?: string;
    model: { modelName: string };
  }) {
    // Exceção explícita e fácil de achar no código: `.setOptions({ crossTenant: true })`.
    // Só para leituras do próprio usuário em várias lojas (ex.: lojas a que ele tem acesso).
    if (this.getOptions().crossTenant === true) return;
    if (!hasStoreId(this.getFilter())) {
      throw new TenantScopeError(this.op ?? 'query', this.model.modelName);
    }
  });

  schema.pre('aggregate', function (this: { pipeline(): PipelineStage[]; _model?: { modelName: string } }) {
    const first = this.pipeline()[0] as { $match?: Record<string, unknown> } | undefined;
    if (!hasStoreId(first?.$match)) {
      throw new TenantScopeError('aggregate', this._model?.modelName ?? 'coleção');
    }
  });
}
