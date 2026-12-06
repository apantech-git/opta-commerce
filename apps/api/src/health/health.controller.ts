import { Public } from '@nestjs/authentication';
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';

@Public()
@Controller('health')
export class HealthController {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  @Get()
  check() {
    const mongo = this.connection.readyState === 1 ? 'up' : 'down';
    if (mongo !== 'up') {
      throw new ServiceUnavailableException({ status: 'error', mongo });
    }
    return { status: 'ok', mongo };
  }
}
