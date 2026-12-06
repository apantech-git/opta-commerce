import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Patch, Post } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { conflict, isDuplicateKey, notFound, unprocessable } from '../common/errors.js';
import { objectId, oid, slug, slugify } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import { CATEGORY_MODEL, type Category, PRODUCT_MODEL, type Product } from './catalog.schemas.js';

const categorySchema = z.object({
  name: z.string().trim().min(1).max(60),
  slug: slug.optional(),
  parentId: objectId.nullable().optional(),
  position: z.number().int().min(0).optional(),
});
type CategoryDto = z.infer<typeof categorySchema>;

const toDto = (c: Category) => ({
  id: String(c._id),
  name: c.name,
  slug: c.slug,
  parentId: c.parentId ? String(c.parentId) : null,
  position: c.position,
});

const slugTaken = () => conflict('SLUG_TAKEN', 'Já existe uma categoria com esse endereço.', { slug: 'Já em uso.' });

@Injectable()
export class CategoriesService {
  constructor(
    @InjectModel(CATEGORY_MODEL) private readonly categories: Model<Category>,
    @InjectModel(PRODUCT_MODEL) private readonly products: Model<Product>,
  ) {}

  async list(storeId: string) {
    const all = await this.categories.find({ storeId }).sort({ position: 1, name: 1 }).lean();
    return all.map(toDto);
  }

  async create(storeId: string, dto: CategoryDto) {
    if (dto.parentId) await this.assertExists(storeId, dto.parentId);
    try {
      const c = await this.categories.create({
        storeId: oid(storeId),
        name: dto.name,
        slug: dto.slug ?? slugify(dto.name),
        parentId: dto.parentId ? oid(dto.parentId) : null,
        position: dto.position ?? 0,
      });
      return toDto(c.toObject());
    } catch (err) {
      if (isDuplicateKey(err)) throw slugTaken();
      throw err;
    }
  }

  async update(storeId: string, id: string, dto: Partial<CategoryDto>) {
    if (dto.parentId) {
      if (dto.parentId === id) throw unprocessable('Uma categoria não pode ficar dentro dela mesma.', { parentId: 'Inválido.' });
      await this.assertExists(storeId, dto.parentId);
    }
    try {
      const c = await this.categories
        .findOneAndUpdate({ storeId, _id: id }, { $set: dto }, { returnDocument: 'after' })
        .lean();
      if (!c) throw notFound('Categoria não encontrada.');
      return toDto(c);
    } catch (err) {
      if (isDuplicateKey(err)) throw slugTaken();
      throw err;
    }
  }

  async remove(storeId: string, id: string) {
    if (await this.products.exists({ storeId, categoryIds: oid(id) })) {
      throw conflict('CATEGORY_IN_USE', 'Há produtos nessa categoria. Mude os produtos de categoria antes.');
    }
    if (await this.categories.exists({ storeId, parentId: oid(id) })) {
      throw conflict('CATEGORY_HAS_CHILDREN', 'Essa categoria tem subcategorias. Remova-as antes.');
    }
    const res = await this.categories.deleteOne({ storeId, _id: id });
    if (res.deletedCount === 0) throw notFound('Categoria não encontrada.');
  }

  /** Garante que todas as categorias existem nesta loja. */
  async assertAll(storeId: string, ids: string[]) {
    if (ids.length === 0) return;
    const count = await this.categories.countDocuments({ storeId, _id: { $in: ids } });
    if (count !== new Set(ids).size) {
      throw unprocessable('Alguma categoria não existe.', { categoryIds: 'Categoria não encontrada.' });
    }
  }

  private async assertExists(storeId: string, id: string) {
    if (!(await this.categories.exists({ storeId, _id: id }))) {
      throw unprocessable('Categoria-mãe não encontrada.', { parentId: 'Não encontrada.' });
    }
  }
}

@Controller('categories')
export class CategoriesController {
  constructor(private readonly service: CategoriesService) {}

  @Get()
  @Can(StorePolicy, 'operate')
  list(@CurrentUser() user: AuthUser) {
    return this.service.list(user.storeId);
  }

  @Post()
  @Can(StorePolicy, 'operate')
  create(@CurrentUser() user: AuthUser, @Body({ schema: categorySchema }) dto: CategoryDto) {
    return this.service.create(user.storeId, dto);
  }

  @Patch(':id')
  @Can(StorePolicy, 'operate')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: objectId }) id: string,
    @Body({ schema: categorySchema.partial() }) dto: Partial<CategoryDto>,
  ) {
    return this.service.update(user.storeId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @Can(StorePolicy, 'operate')
  async remove(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    await this.service.remove(user.storeId, id);
  }
}
