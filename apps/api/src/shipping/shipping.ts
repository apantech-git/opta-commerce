import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';

/** Uma forma de entrega cotada, já em centavos. `id` é o serviço na transportadora (guardado no pedido). */
export type ShippingOption = {
  id: string;
  carrier: string;
  service: string;
  priceCents: number;
  /** Prazo em dias úteis, contado da postagem. */
  deadlineDays: number;
};

/** Um item a enviar: peso e medidas de uma unidade, valor declarado e quantidade. */
export type Parcel = {
  id: string;
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  unitValueCents: number;
  quantity: number;
};

/**
 * Medidas usadas quando a variação não tem peso ou medidas no cadastro: uma
 * caixa pequena, no mínimo que os Correios aceitam. O lojista deve preencher
 * o real para o frete sair certo.
 */
export const DEFAULT_PARCEL = { weightGrams: 300, lengthCm: 16, widthCm: 11, heightCm: 4 } as const;

/** Erro de frete com mensagem para o cliente. */
export class ShippingError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Camada própria de frete (o Melhor Envio é a primeira implementação; os testes usam uma falsa). */
export abstract class ShippingProvider {
  abstract enabled(): boolean;
  /** Opções disponíveis, da mais barata para a mais cara. Com `serviceId`, só aquela (se ainda existir). */
  abstract quote(fromZip: string, toZip: string, parcels: Parcel[], serviceId?: string): Promise<ShippingOption[]>;
}

type MeOption = {
  id?: number;
  name?: string;
  price?: string;
  custom_price?: string;
  delivery_time?: number;
  custom_delivery_time?: number;
  error?: string;
  company?: { name?: string };
};

/** "18.64" (reais, como o Melhor Envio manda) para 1864 centavos, sem passar por float. */
export function reaisToCents(v: string | number | undefined): number | null {
  if (v === undefined || v === null) return null;
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(String(v).trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
}

const reais = (cents: number) => (cents / 100).toFixed(2);

/** Cliente da API v2 do Melhor Envio (https://docs.melhorenvio.com.br). */
@Injectable()
export class MelhorEnvioShipping extends ShippingProvider {
  private readonly log = new Logger('Melhor Envio');
  private readonly url: string;
  private readonly token: string;
  private readonly userAgent: string;

  constructor(config: ConfigService<Env, true>) {
    super();
    this.url = config.get('MELHOR_ENVIO_API_URL', { infer: true }).replace(/\/$/, '');
    this.token = config.get('MELHOR_ENVIO_TOKEN', { infer: true });
    const contact = config.get('MELHOR_ENVIO_CONTACT', { infer: true });
    // O Melhor Envio pede o nome da aplicação e um e-mail de contato técnico.
    this.userAgent = contact ? `Opta Commerce (${contact})` : 'Opta Commerce';
  }

  enabled() {
    return this.token !== '';
  }

  async quote(fromZip: string, toZip: string, parcels: Parcel[], serviceId?: string): Promise<ShippingOption[]> {
    if (!this.enabled()) throw new ShippingError('O cálculo de frete não está configurado na plataforma.', 503);
    const body = {
      from: { postal_code: fromZip },
      to: { postal_code: toZip },
      products: parcels.map((p) => ({
        id: p.id,
        weight: Number((p.weightGrams / 1000).toFixed(3)),
        length: p.lengthCm,
        width: p.widthCm,
        height: p.heightCm,
        insurance_value: Number(reais(p.unitValueCents)),
        quantity: p.quantity,
      })),
      ...(serviceId && { services: serviceId }),
    };

    let res: Response;
    try {
      res = await fetch(`${this.url}/me/shipment/calculate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': this.userAgent,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      this.log.warn(`Cotação: ${(err as Error).message}`);
      throw new ShippingError('Não foi possível calcular o frete agora. Tente de novo em instantes.', 503);
    }
    const data = (await res.json().catch(() => null)) as MeOption[] | MeOption | { message?: string } | null;
    if (!res.ok) {
      this.log.warn(`Cotação: HTTP ${res.status}`);
      // CEP de destino que não existe volta como 422.
      if (res.status === 422) throw new ShippingError('Confira o CEP: não encontramos entrega para ele.', 422);
      throw new ShippingError('Não foi possível calcular o frete agora. Tente de novo em instantes.', 502);
    }
    const list = Array.isArray(data) ? data : data ? [data as MeOption] : [];
    return list
      .filter((o) => !o.error && o.id !== undefined)
      .map((o) => ({
        id: String(o.id),
        carrier: o.company?.name ?? '',
        service: o.name ?? '',
        priceCents: reaisToCents(o.custom_price ?? o.price) ?? -1,
        deadlineDays: o.custom_delivery_time ?? o.delivery_time ?? 0,
      }))
      .filter((o) => o.priceCents >= 0)
      .sort((a, b) => a.priceCents - b.priceCents || a.deadlineDays - b.deadlineDays);
  }
}
