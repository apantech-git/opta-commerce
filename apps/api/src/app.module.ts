import { mkdirSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { LocalDisk, StorageModule } from '@nestjs/storage';
import { minutes, seconds, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccountsService, CustomerAuthController, StorefrontAccountController } from './accounts/accounts.js';
import { OAuthSocialLogin, SocialLogin } from './accounts/social.js';
import { GaCollector, HttpGaCollector, MarketingController, MarketingService } from './marketing/marketing.js';
import { DemoInstagramClient, GraphInstagramClient, InstagramClient } from './social/instagram.client.js';
import { InstagramCallbackController, SocialController, SocialService } from './social/social.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { JwtAuth } from './auth/jwt-auth.provider.js';
import { RefreshCookie } from './auth/refresh-cookie.js';
import { MongoRefreshTokenStore } from './auth/refresh-token.store.js';
import { CategoriesController, CategoriesService } from './catalog/categories.js';
import { ProductsController } from './catalog/products.controller.js';
import { ProductsService } from './catalog/products.service.js';
import { CouponsController, CouponsService } from './coupons/coupons.js';
import { PartnersController, PartnersService } from './coupons/partners.js';
import { FinanceController, FinanceService } from './finance/finance.js';
import { CustomersController, CustomersService } from './orders/customers.js';
import { OrdersController } from './orders/orders.controller.js';
import { OrdersService } from './orders/orders.service.js';
import { PlatformPolicy } from './common/platform.policy.js';
import { StorePolicy } from './common/store.policy.js';
import { AdminController, AdminService } from './admin/admin.js';
import { ReportsController, ReportsService } from './admin/reports.js';
import { AdminChatController, ChatController, ChatService, StorefrontChatController } from './chat/chat.js';
import { Mailer, SmtpMailer } from './mail/mailer.js';
import { type Env, validateEnv } from './config/env.js';
import { ModelsModule } from './database/models.module.js';
import { AsaasGateway } from './payments/asaas.gateway.js';
import { PaymentGateway } from './payments/payment-gateway.js';
import { PaymentsController, PaymentsService } from './payments/payments.js';
import { AsaasWebhookController } from './payments/webhook.js';
import { CheckoutController, CheckoutService } from './checkout/checkout.js';
import { StorefrontSubscriptionsController, SubscriptionsController, SubscriptionsService } from './subscriptions/subscriptions.js';
import { MelhorEnvioShipping, ShippingProvider } from './shipping/shipping.js';
import { NotificationsController, NotificationsService } from './notifications/notifications.js';
import { HealthController } from './health/health.controller.js';
import { StockController, StockService } from './stock/stock.js';
import { AppearanceController, AppearanceService } from './stores/appearance.js';
import { StorefrontController, StorefrontService, TlsCheckController } from './stores/storefront.js';
import { StoresController } from './stores/stores.controller.js';
import { StoresService } from './stores/stores.service.js';
import { UploadsController } from './uploads/uploads.controller.js';
import { UploadsService } from './uploads/uploads.service.js';
import { createObserveModule } from '@nestjs/observe';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

/** Rotas de login e cadastro (do lojista e dos clientes das lojas) têm limite próprio, por IP + e-mail. */
const AUTH_PATHS = new Set(['/v1/auth/login', '/v1/auth/signup']);
const isAuthPath = (path: string) => AUTH_PATHS.has(path) || /^\/v1\/public\/storefront\/[^/]+\/account\/(login|signup)$/.test(path);
type Req = { path?: string; ip?: string; body?: { email?: unknown }; headers?: Record<string, unknown> };

/**
 * A loja virtual (Next) chama a API pela rede interna, sem passar pelo Caddy:
 * todos os clientes dela chegariam com o mesmo IP e esgotariam o limite geral.
 * Essas chamadas não têm X-Forwarded-For e vêm de IP privado; quem vem de fora
 * passa pelo Caddy, que sempre preenche o cabeçalho com o IP real.
 */
const PRIVATE_IP = /^(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|::1$|::ffff:(127|10|172|192)\.|f[cd])/;
const fromStorefront = (req: Req) =>
  (req.path ?? '').startsWith('/v1/public/storefront/') && !req.headers?.['x-forwarded-for'] && PRIVATE_IP.test(req.ip ?? '');

/** Pasta das fotos: criada se faltar e resolvida pelo caminho real (o disco recusa atalhos e links). */
function uploadsRoot(dir: string) {
  const abs = resolve(dir);
  mkdirSync(abs, { recursive: true });
  return realpathSync.native(abs);
}

@Module({
  imports: [
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY,
      appSecret: process.env.OBSERVE_APP_SECRET,
      serviceId: 'api-aptch-opta',
    }),
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env.local', '.env'], validate: validateEnv }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({ uri: config.get('MONGODB_URI', { infer: true }) }),
    }),
    ModelsModule,

    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        accessToken: {
          key: config.get('JWT_SECRET', { infer: true }),
          issuer: config.get('JWT_ISSUER', { infer: true }),
          audience: 'opta-dashboard',
          ttl: '15m',
        },
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
      }),
    }),
    // Depois da autenticação: nega por padrão; cada rota declara @Can, @Can.Anyone ou @Public.
    AuthorizationModule.forRoot({ policies: [StorePolicy, PlatformPolicy] }),

    ThrottlerModule.forRoot({
      throttlers: [
        { name: 'default', ttl: minutes(1), limit: 300, skipIf: (ctx) => fromStorefront(ctx.switchToHttp().getRequest<Req>()) },
        {
          name: 'auth',
          ttl: minutes(15),
          limit: 10,
          blockDuration: minutes(15),
          skipIf: (ctx) => !isAuthPath(ctx.switchToHttp().getRequest<Req>().path ?? ''),
          getTracker: (req: Req) => {
            const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : '';
            return `${req.ip}:${email}`;
          },
        },
        { name: 'burst', ttl: seconds(1), limit: 30, skipIf: (ctx) => fromStorefront(ctx.switchToHttp().getRequest<Req>()) },
      ],
    }),

    StorageModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        disks: {
          images: new LocalDisk({
            root: uploadsRoot(config.get('UPLOADS_DIR', { infer: true })),
            publicUrl: `${config.get('PUBLIC_URL', { infer: true }).replace(/\/$/, '')}/uploads`,
          }),
        },
      }),
    }),
  ],
  controllers: [
    MarketingController,
    SocialController,
    InstagramCallbackController,
    HealthController,
    AuthController,
    StoresController,
    AppearanceController,
    StorefrontController,
    TlsCheckController,
    CategoriesController,
    ProductsController,
    StockController,
    OrdersController,
    CustomersController,
    CouponsController,
    PartnersController,
    FinanceController,
    UploadsController,
    PaymentsController,
    AsaasWebhookController,
    CheckoutController,
    SubscriptionsController,
    StorefrontSubscriptionsController,
    StorefrontAccountController,
    CustomerAuthController,
    NotificationsController,
    AdminController,
    ReportsController,
    ChatController,
    AdminChatController,
    StorefrontChatController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    JwtAuth,
    MongoRefreshTokenStore,
    RefreshCookie,
    AuthService,
    StoresService,
    AppearanceService,
    StorefrontService,
    CategoriesService,
    ProductsService,
    StockService,
    OrdersService,
    CustomersService,
    CouponsService,
    PartnersService,
    FinanceService,
    UploadsService,
    PaymentsService,
    CheckoutService,
    SubscriptionsService,
    AccountsService,
    NotificationsService,
    AdminService,
    ReportsService,
    ChatService,
    { provide: Mailer, useClass: SmtpMailer },
    { provide: SocialLogin, useClass: OAuthSocialLogin },
    SocialService,
    MarketingService,
    { provide: GaCollector, useClass: HttpGaCollector },
    {
      // Sem app da Meta, em desenvolvimento, entra a conta de demonstração.
      provide: InstagramClient,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        config.get('NODE_ENV', { infer: true }) === 'development' && !config.get('INSTAGRAM_APP_ID', { infer: true })
          ? new DemoInstagramClient()
          : new GraphInstagramClient(config),
    },
    { provide: ShippingProvider, useClass: MelhorEnvioShipping },
    // Gateway de pagamento atrás da camada própria (os testes trocam por um falso).
    { provide: PaymentGateway, useClass: AsaasGateway },
  ],
})
export class AppModule {}
