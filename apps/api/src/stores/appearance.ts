import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Get, Injectable, Put } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import {
  type Appearance,
  defaultAppearance,
  HEX_COLOR,
  INTRO_ANIMATIONS,
  INTRO_BACKGROUNDS,
  INTRO_SECONDS,
  type ResolvedAppearance,
  TEMPLATE_IDS,
  type TemplateId,
} from '@opta/shared';
import type { Model } from 'mongoose';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { notFound } from '../common/errors.js';
import { objectId, oid } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { STORE_MODEL, type Store } from './store.schema.js';

const color = z.string().trim().regex(HEX_COLOR, 'Use uma cor no formato #rrggbb.').toLowerCase();
const text = (max: number) => z.string().trim().max(max, `Até ${max} caracteres.`);

export const appearanceSchema = z.object({
  template: z.enum(TEMPLATE_IDS),
  logoImageId: objectId.nullable(),
  bannerImageId: objectId.nullable(),
  colors: z.object({ primary: color, accent: color, background: color, text: color }),
  texts: z.object({
    announcement: text(120),
    heroEyebrow: text(40),
    heroTitle: text(80).min(1, 'Escreva o título do banner.'),
    heroSubtitle: text(220),
    heroCta: text(28).min(1, 'Escreva o texto do botão.'),
    featuredTitle: text(50).min(1, 'Escreva o título da vitrine.'),
    about: text(400),
  }),
  intro: z.object({
    enabled: z.boolean(),
    animation: z.enum(INTRO_ANIMATIONS),
    text: text(80),
    background: z.enum(INTRO_BACKGROUNDS),
    seconds: z
      .number()
      .min(INTRO_SECONDS.min, `De ${INTRO_SECONDS.min} a ${INTRO_SECONDS.max} segundos.`)
      .max(INTRO_SECONDS.max, `De ${INTRO_SECONDS.min} a ${INTRO_SECONDS.max} segundos.`)
      .transform((v) => Math.round(v * 10) / 10),
  }),
});
export type AppearanceDto = z.infer<typeof appearanceSchema>;

type StoredAppearance = NonNullable<Store['appearance']>;

@Injectable()
export class AppearanceService {
  constructor(
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    private readonly uploads: UploadsService,
  ) {}

  /** A aparência salva, ou a padrão (Editorial) se a loja ainda não escolheu. */
  resolve(stored: StoredAppearance | null | undefined): ResolvedAppearance & { saved: boolean } {
    if (!stored?.template) return { ...defaultAppearance(), logoUrl: null, bannerUrl: null, saved: false };
    const base = defaultAppearance(stored.template as TemplateId);
    const pick = <T extends object>(fallback: T, value: Partial<T> | null | undefined): T =>
      Object.fromEntries(Object.entries(fallback).map(([k, v]) => [k, (value as Record<string, unknown> | undefined)?.[k] ?? v])) as T;
    return {
      template: stored.template as TemplateId,
      logoImageId: stored.logoImageId ? String(stored.logoImageId) : null,
      bannerImageId: stored.bannerImageId ? String(stored.bannerImageId) : null,
      colors: pick(base.colors, stored.colors as Partial<Appearance['colors']>),
      texts: pick(base.texts, stored.texts as Partial<Appearance['texts']>),
      intro: pick(base.intro, stored.intro as Partial<Appearance['intro']>),
      logoUrl: stored.logoKey ? this.uploads.url(stored.logoKey) : null,
      bannerUrl: stored.bannerKey ? this.uploads.url(stored.bannerKey) : null,
      saved: true,
    };
  }

  async get(storeId: string) {
    const store = await this.stores.findById(storeId).select('appearance').lean();
    if (!store) throw notFound('Loja não encontrada.');
    return this.resolve(store.appearance);
  }

  async update(storeId: string, dto: AppearanceDto) {
    // As fotos precisam ser desta loja (resolve recusa as de outra).
    const ids = [dto.logoImageId, dto.bannerImageId].filter((v): v is string => !!v);
    const images = await this.uploads.resolve(storeId, ids);
    const keyOf = (id: string | null) => (id ? (images.find((i) => String(i._id) === id)?.key ?? null) : null);
    const appearance: StoredAppearance = {
      template: dto.template,
      logoImageId: dto.logoImageId ? oid(dto.logoImageId) : null,
      logoKey: keyOf(dto.logoImageId),
      bannerImageId: dto.bannerImageId ? oid(dto.bannerImageId) : null,
      bannerKey: keyOf(dto.bannerImageId),
      colors: dto.colors,
      texts: dto.texts,
      intro: dto.intro,
      updatedAt: new Date(),
    };
    const store = await this.stores.findByIdAndUpdate(storeId, { $set: { appearance } }, { returnDocument: 'after' }).select('appearance').lean();
    if (!store) throw notFound('Loja não encontrada.');
    return this.resolve(store.appearance);
  }
}

@Controller()
export class AppearanceController {
  constructor(private readonly appearance: AppearanceService) {}

  @Get('store/appearance')
  @Can(StorePolicy, 'operate')
  get(@CurrentUser() user: AuthUser) {
    return this.appearance.get(user.storeId);
  }

  /** Aparência é dado da loja: só o dono muda. */
  @Put('store/appearance')
  @Can(StorePolicy, 'manage')
  update(@CurrentUser() user: AuthUser, @Body({ schema: appearanceSchema }) dto: AppearanceDto) {
    return this.appearance.update(user.storeId, dto);
  }
}
