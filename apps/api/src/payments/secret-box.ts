import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Criptografia simétrica (AES-256-GCM) das chaves de API das subcontas no banco.
 * Formato guardado: `v1.<iv>.<tag>.<dados>` em base64url.
 */
export class SecretBox {
  private readonly key: Buffer;

  /**
   * `secret` vazio: chave derivada do `fallback` (JWT_SECRET), separada do uso original.
   * `purpose`: outro uso (ex.: tokens do Instagram) ganha uma chave própria, derivada do mesmo segredo.
   */
  constructor(secret: string, fallback: string, purpose?: string) {
    if (purpose) {
      this.key = Buffer.from(hkdfSync('sha256', secret || fallback, 'opta', purpose, 32));
      return;
    }
    this.key = secret
      ? createHash('sha256').update(secret).digest()
      : Buffer.from(hkdfSync('sha256', fallback, 'opta', 'opta-payments-v1', 32));
  }

  seal(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return ['v1', iv, cipher.getAuthTag(), data].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
  }

  open(sealed: string): string {
    const [v, iv, tag, data] = sealed.split('.');
    if (v !== 'v1' || !iv || !tag || !data) throw new Error('Segredo em formato desconhecido.');
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  }
}
