import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { serveFile } from '@nestjs/storage';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { apiError } from '../common/errors.js';
import { objectId } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import { UploadsService } from './uploads.service.js';

const MAX_BYTES = 8 * 1024 * 1024;

@Controller()
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  /** Envio de foto (multipart, campo `file`). Responde com o `id` para usar no produto. */
  @Post('uploads/images')
  @Can(StorePolicy, 'operate')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES, files: 1 } }))
  upload(@CurrentUser() user: AuthUser, @UploadedFile() file: { buffer: Buffer } | undefined) {
    if (!file?.buffer?.length) {
      throw apiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', 'Escolha uma foto para enviar.', {
        file: 'Obrigatório.',
      });
    }
    return this.uploads.uploadImage(user.storeId, user.id, file.buffer);
  }

  @Delete('uploads/images/:id')
  @HttpCode(204)
  @Can(StorePolicy, 'operate')
  async remove(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    await this.uploads.remove(user.storeId, id);
  }

  /** Arquivo público (as fotos aparecem na loja). Fica fora do prefixo /v1. */
  @Public()
  @Get('uploads/:storeId/:file')
  serve(
    @Param('storeId', { schema: objectId }) storeId: string,
    @Param('file', { schema: z.string().regex(/^[0-9a-f-]{36}\.webp$/) }) file: string,
    @Req() req: unknown,
    @Res({ passthrough: true }) res: unknown,
  ) {
    return serveFile(this.uploads.storageDisk, `${storeId}/${file}`, {
      req,
      res,
      disposition: 'inline',
      cacheControl: 'public, max-age=31536000, immutable',
    });
  }
}
