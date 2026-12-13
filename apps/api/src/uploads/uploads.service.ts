import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { StorageDisk } from '@nestjs/storage';
import type { Model } from 'mongoose';
import sharp from 'sharp';
import { IMAGE_MODEL, type Image, PRODUCT_MODEL, type Product } from '../catalog/catalog.schemas.js';
import { apiError, conflict, notFound } from '../common/errors.js';
import { oid } from '../common/schemas.js';
import { STORE_MODEL, type Store } from '../stores/store.schema.js';

const ACCEPTED = new Set(['jpeg', 'png', 'webp', 'heif', 'avif']);
const MAX_SIDE = 2000;

export interface UploadedImage {
  id: string;
  key: string;
  url: string;
  width: number;
  height: number;
  size: number;
}

/**
 * Fotos dos produtos. Por enquanto num disco local (volume da VPS); para
 * passar ao Cloudflare R2 basta trocar o disco em app.module.ts por um S3Disk,
 * sem mexer aqui: guardamos só a chave e montamos a URL na resposta.
 */
@Injectable()
export class UploadsService {
  constructor(
    private readonly disk: StorageDisk,
    @InjectModel(IMAGE_MODEL) private readonly images: Model<Image>,
    @InjectModel(PRODUCT_MODEL) private readonly products: Model<Product>,
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
  ) {}

  url(key: string) {
    return this.disk.url(key);
  }

  /** Normaliza a foto (gira pelo EXIF, até 2000 px, WebP) e guarda. */
  async uploadImage(storeId: string, userId: string, input: Buffer): Promise<UploadedImage> {
    let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
    try {
      meta = await sharp(input).metadata();
    } catch {
      throw unsupported();
    }
    if (!meta.format || !ACCEPTED.has(meta.format)) throw unsupported();

    const { data, info } = await sharp(input)
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });

    const key = `${storeId}/${randomUUID()}.webp`;
    await this.disk.put(key, data, {
      contentType: 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    const doc = await this.images.create({
      storeId: oid(storeId),
      key,
      width: info.width,
      height: info.height,
      size: info.size,
      uploadedBy: oid(userId),
    });
    return { id: String(doc._id), key, url: this.url(key), width: info.width, height: info.height, size: info.size };
  }

  /** As imagens pedidas, garantindo que todas são desta loja. */
  async resolve(storeId: string, ids: string[]) {
    if (ids.length === 0) return [];
    const docs = await this.images.find({ storeId, _id: { $in: ids } }).lean();
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    const missing = ids.filter((id) => !byId.has(id));
    if (missing.length) {
      throw apiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', 'Alguma foto não foi encontrada. Envie de novo.', {
        images: 'Foto não encontrada.',
      });
    }
    return ids.map((id) => byId.get(id)!);
  }

  async remove(storeId: string, id: string) {
    const doc = await this.images.findOne({ storeId, _id: id }).lean();
    if (!doc) throw notFound('Imagem não encontrada.');
    if (await this.products.exists({ storeId, 'images.imageId': doc._id })) {
      throw conflict('IMAGE_IN_USE', 'Essa foto está em uso por um produto. Tire-a do produto antes.');
    }
    const inAppearance = await this.stores.exists({
      _id: oid(storeId),
      $or: [{ 'appearance.logoImageId': doc._id }, { 'appearance.bannerImageId': doc._id }],
    });
    if (inAppearance) {
      throw conflict('IMAGE_IN_USE', 'Essa foto é o logo ou o banner da loja. Troque na Aparência da loja antes.');
    }
    await this.disk.delete(doc.key);
    await this.images.deleteOne({ storeId, _id: doc._id });
  }

  get storageDisk() {
    return this.disk;
  }
}

const unsupported = () =>
  apiError(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'UNSUPPORTED_IMAGE', 'Envie uma foto em JPG, PNG, WebP, HEIC ou AVIF.');
