import { RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, ObserveInstrument } from './app.module.js';
import { createValidationPipe } from './common/validation.js';

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
  });
  configureApp(app);
  return app;
}

export function configureApp(app: NestExpressApplication) {
  // Atrás do Caddy (rede interna do Docker): o IP real do cliente vem no X-Forwarded-For.
  app.set('trust proxy', 'loopback, uniquelocal');
  app.setGlobalPrefix('v1', {
    exclude: ['health', { path: 'uploads/:storeId/:file', method: RequestMethod.GET }],
  });
  app.enableCors({
    origin: (process.env.CORS_ORIGINS ?? '').split(',').filter(Boolean),
    credentials: true,
  });
  app.useGlobalPipes(createValidationPipe());
  app.enableShutdownHooks();
}

if (process.env.VITEST === undefined) {
  const app = await createApp();
  await app.listen(process.env.PORT ?? 3333);
}
