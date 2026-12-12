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
import { StorePolicy } from './common/store.policy.js';
import { type Env, validateEnv } from './config/env.js';
import { ModelsModule } from './database/models.module.js';
import { HealthController } from './health/health.controller.js';
import { StockController, StockService } from './stock/stock.js';
import { StoresController } from './stores/stores.controller.js';
import { StoresService } from './stores/stores.service.js';
import { UploadsController } from './uploads/uploads.controller.js';
import { UploadsService } from './uploads/uploads.service.js';
import { createObserveModule } from '@nestjs/observe';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

/** Rotas de login e cadastro têm limite próprio, por IP + e-mail. */
const AUTH_PATHS = new Set(['/v1/auth/login', '/v1/auth/signup']);
type Req = { path?: string; ip?: string; body?: { email?: unknown } };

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
    AuthorizationModule.forRoot({ policies: [StorePolicy] }),

    ThrottlerModule.forRoot({
      throttlers: [
        { name: 'default', ttl: minutes(1), limit: 300 },
        {
          name: 'auth',
          ttl: minutes(15),
          limit: 10,
          blockDuration: minutes(15),
          skipIf: (ctx) => !AUTH_PATHS.has(ctx.switchToHttp().getRequest<Req>().path ?? ''),
          getTracker: (req: Req) => {
            const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : '';
            return `${req.ip}:${email}`;
          },
        },
        { name: 'burst', ttl: seconds(1), limit: 30 },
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
    HealthController,
    AuthController,
    StoresController,
    CategoriesController,
    ProductsController,
    StockController,
    OrdersController,
    CustomersController,
    CouponsController,
    PartnersController,
    FinanceController,
    UploadsController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    JwtAuth,
    MongoRefreshTokenStore,
    RefreshCookie,
    AuthService,
    StoresService,
    CategoriesService,
    ProductsService,
    StockService,
    OrdersService,
    CustomersService,
    CouponsService,
    PartnersService,
    FinanceService,
    UploadsService,
  ],
})
export class AppModule {}
