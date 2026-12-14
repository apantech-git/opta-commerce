import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { objectId } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import {
  type AddMemberDto,
  addMemberSchema,
  type ChangeSlugDto,
  changeSlugSchema,
  storeSlug,
  toStoreDto,
  type UpdateStoreDto,
  updateMemberSchema,
  updateStoreSchema,
} from './stores.dto.js';
import { StoresService } from './stores.service.js';

@Controller()
export class StoresController {
  constructor(private readonly stores: StoresService) {}

  /** Para o cadastro: o endereço da loja está livre? */
  @Public()
  @Get('stores/slug-available')
  async slugAvailable(@Query('slug', { schema: z.string() }) raw: string) {
    const parsed = storeSlug.safeParse(raw);
    if (!parsed.success) return { slug: raw, available: false, reason: parsed.error.issues[0]?.message };
    return { slug: parsed.data, available: await this.stores.isSlugAvailable(parsed.data) };
  }

  @Get('store')
  @Can(StorePolicy, 'operate')
  async get(@CurrentUser() user: AuthUser) {
    return toStoreDto(await this.stores.get(user.storeId));
  }

  @Patch('store')
  @Can(StorePolicy, 'manage')
  async update(@CurrentUser() user: AuthUser, @Body({ schema: updateStoreSchema }) dto: UpdateStoreDto) {
    return toStoreDto(await this.stores.update(user.storeId, dto));
  }

  // ---------- Endereço da loja ----------

  @Get('store/slug-check')
  @Can(StorePolicy, 'manage')
  slugCheck(@CurrentUser() user: AuthUser, @Query('slug', { schema: z.string().max(100) }) raw: string) {
    return this.stores.checkSlug(user.storeId, raw);
  }

  /** O endereço é a loja inteira: só o dono troca. */
  @Patch('store/slug')
  @Can(StorePolicy, 'manage')
  async changeSlug(@CurrentUser() user: AuthUser, @Body({ schema: changeSlugSchema }) dto: ChangeSlugDto) {
    return toStoreDto(await this.stores.changeSlug(user.storeId, dto.slug));
  }

  // ---------- Equipe ----------

  @Get('store/members')
  @Can(StorePolicy, 'manage')
  members(@CurrentUser() user: AuthUser) {
    return this.stores.listMembers(user.storeId);
  }

  @Post('store/members')
  @Can(StorePolicy, 'manage')
  addMember(@CurrentUser() user: AuthUser, @Body({ schema: addMemberSchema }) dto: AddMemberDto) {
    return this.stores.addMember(user.storeId, dto);
  }

  @Patch('store/members/:userId')
  @Can(StorePolicy, 'manage')
  updateMember(
    @CurrentUser() user: AuthUser,
    @Param('userId', { schema: objectId }) userId: string,
    @Body({ schema: updateMemberSchema }) dto: z.infer<typeof updateMemberSchema>,
  ) {
    return this.stores.updateMember(user.storeId, userId, dto.role);
  }

  @Delete('store/members/:userId')
  @HttpCode(204)
  @Can(StorePolicy, 'manage')
  async removeMember(@CurrentUser() user: AuthUser, @Param('userId', { schema: objectId }) userId: string) {
    await this.stores.removeMember(user.storeId, userId);
  }
}
