import { ServiceUnavailableException } from '@nestjs/common';
import type { Connection } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { HealthController } from './health.controller.js';

const withState = (readyState: number) =>
  new HealthController({ readyState } as unknown as Connection);

describe('HealthController', () => {
  it('responde ok quando o Mongo está conectado', () => {
    expect(withState(1).check()).toEqual({ status: 'ok', mongo: 'up' });
  });

  it('responde 503 quando o Mongo está desconectado', () => {
    expect(() => withState(0).check()).toThrow(ServiceUnavailableException);
  });
});
