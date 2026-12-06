import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import type { AuthUser } from '../common/auth-user.js';
import { objectId } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import {
  type CreateProductDto,
  createProductSchema,
  type ListProductsQuery,
  listProductsQuery,
  type UpdateProductDto,
  updateProductSchema,
} from './products.dto.js';
import { ProductsService } from './products.service.js';

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @Can(StorePolicy, 'operate')
  list(@CurrentUser() user: AuthUser, @Query({ schema: listProductsQuery }) q: ListProductsQuery) {
    return this.products.list(user.storeId, q);
  }

  @Post()
  @Can(StorePolicy, 'operate')
  create(@CurrentUser() user: AuthUser, @Body({ schema: createProductSchema }) dto: CreateProductDto) {
    return this.products.create(user.storeId, user.id, dto);
  }

  @Get(':id')
  @Can(StorePolicy, 'operate')
  get(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    return this.products.get(user.storeId, id);
  }

  @Patch(':id')
  @Can(StorePolicy, 'operate')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: objectId }) id: string,
    @Body({ schema: updateProductSchema }) dto: UpdateProductDto,
  ) {
    return this.products.update(user.storeId, id, user.id, dto);
  }

  /** Arquiva o produto (não apaga). */
  @Delete(':id')
  @HttpCode(204)
  @Can(StorePolicy, 'operate')
  async archive(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    await this.products.archive(user.storeId, id);
  }
}
