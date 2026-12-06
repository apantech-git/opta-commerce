import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import type { AuthUser } from '../common/auth-user.js';
import { objectId } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import {
  type ChangeStatusDto,
  changeStatusSchema,
  type ListOrdersQuery,
  listOrdersQuery,
  OrdersService,
} from './orders.service.js';

/**
 * Pedidos no painel: lista, ficha e mudanças de status pela equipe.
 * Pedidos nascem no checkout da loja (semana 3), não aqui.
 */
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @Can(StorePolicy, 'operate')
  list(@CurrentUser() user: AuthUser, @Query({ schema: listOrdersQuery }) q: ListOrdersQuery) {
    return this.orders.list(user.storeId, q);
  }

  @Get('summary')
  @Can(StorePolicy, 'operate')
  summary(@CurrentUser() user: AuthUser) {
    return this.orders.summary(user.storeId);
  }

  @Get(':id')
  @Can(StorePolicy, 'operate')
  get(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    return this.orders.get(user.storeId, id);
  }

  @Post(':id/status')
  @HttpCode(200)
  @Can(StorePolicy, 'operate')
  changeStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: objectId }) id: string,
    @Body({ schema: changeStatusSchema }) dto: ChangeStatusDto,
  ) {
    return this.orders.changeStatus(user.storeId, id, dto, { userId: user.id });
  }
}
