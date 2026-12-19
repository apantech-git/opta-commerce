import { timingSafeEqual } from 'node:crypto';
import { Public } from '@nestjs/authentication';
import { Body, Controller, Headers, HttpCode, HttpException, Logger, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import { CheckoutService } from '../checkout/checkout.js';
import type { Env } from '../config/env.js';
import { SubscriptionsService } from '../subscriptions/subscriptions.js';
import { PaymentsService } from './payments.js';

const webhookSchema = z
  .object({
    id: z.string().optional(),
    event: z.string(),
    account: z.object({ id: z.string() }).partial().optional(),
    accountStatus: z.record(z.string(), z.unknown()).optional(),
    payment: z.object({ id: z.string(), externalReference: z.string().nullish(), subscription: z.string().nullish() }).loose().optional(),
    subscription: z.object({ id: z.string(), externalReference: z.string().nullish() }).loose().optional(),
  })
  .loose();

/**
 * Avisos do Asaas: situação da conta do lojista e cobranças dos pedidos.
 * Confere a senha do cabeçalho antes de qualquer coisa. O aviso de cobrança
 * só dispara a conferência: a situação é sempre lida de novo no Asaas.
 */
@Public()
@Controller('public/asaas/webhook')
export class AsaasWebhookController {
  private readonly log = new Logger('Asaas webhook');
  private readonly token: Buffer;

  constructor(
    private readonly payments: PaymentsService,
    private readonly checkout: CheckoutService,
    private readonly subscriptions: SubscriptionsService,
    config: ConfigService<Env, true>,
  ) {
    this.token = Buffer.from(config.get('ASAAS_WEBHOOK_TOKEN', { infer: true }));
  }

  @Post()
  @HttpCode(200)
  async receive(@Headers('asaas-access-token') given: string | undefined, @Body({ schema: webhookSchema }) body: z.infer<typeof webhookSchema>) {
    const g = Buffer.from(given ?? '');
    if (!this.token.length || g.length !== this.token.length || !timingSafeEqual(g, this.token)) {
      throw new HttpException({ statusCode: 401, code: 'UNAUTHORIZED', message: 'Aviso recusado.' }, 401);
    }
    if (body.event.startsWith('ACCOUNT_STATUS_') && body.account?.id && body.accountStatus) {
      await this.payments.onAccountStatus(body.account.id, body.accountStatus);
    } else if (body.event.startsWith('PAYMENT_') && (body.payment?.subscription || body.payment?.externalReference?.includes(':sub:'))) {
      // Cobrança de um mês da assinatura.
      await this.subscriptions.onGatewayEvent(body.payment.externalReference, body.payment.subscription);
    } else if (body.event.startsWith('SUBSCRIPTION_') && body.subscription) {
      await this.subscriptions.onGatewayEvent(body.subscription.externalReference, body.subscription.id);
    } else if (body.event.startsWith('PAYMENT_') && body.payment?.externalReference) {
      await this.checkout.onChargeEvent(body.payment.externalReference, body.payment.id);
    } else {
      this.log.log(`Evento ${body.event} sem ação.`);
    }
    return { received: true };
  }
}
