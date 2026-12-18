import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import type { Env } from '../config/env.js';

export type MailMessage = {
  to: string[];
  subject: string;
  html: string;
  text: string;
  /** Nome que aparece no remetente (o endereço é sempre o do MAIL_FROM). */
  fromName?: string;
};

/** Envio de e-mails. Os testes trocam por um falso que só guarda o que seria enviado. */
export abstract class Mailer {
  /** Envia ou lança erro. Quem chama decide se a falha importa (os avisos de mensagem não travam a conversa). */
  abstract send(message: MailMessage): Promise<void>;
}

/** Endereço puro de "Nome <endereco>". */
const addressOf = (from: string) => from.match(/<([^>]+)>/)?.[1] ?? from.trim();
/** Nome no remetente sem aspas nem quebras, que quebrariam o cabeçalho. */
const cleanName = (name: string) => name.replace(/["\r\n<>]/g, '').trim().slice(0, 80);

@Injectable()
export class SmtpMailer extends Mailer {
  private readonly log = new Logger('Mailer');
  private readonly transport: Transporter | null;
  private readonly from: string;
  private readonly dev: boolean;

  constructor(config: ConfigService<Env, true>) {
    super();
    this.from = config.get('MAIL_FROM', { infer: true });
    this.dev = config.get('NODE_ENV', { infer: true }) === 'development';
    const host = config.get('SMTP_HOST', { infer: true });
    const user = config.get('SMTP_USER', { infer: true });
    this.transport = host
      ? nodemailer.createTransport({
          host,
          port: config.get('SMTP_PORT', { infer: true }),
          secure: config.get('SMTP_SECURE', { infer: true }),
          requireTLS: !config.get('SMTP_SECURE', { infer: true }),
          auth: user ? { user, pass: config.get('SMTP_PASS', { infer: true }) } : undefined,
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 20_000,
        })
      : null;
    if (!host) this.log.warn('SMTP_HOST vazio: os avisos por e-mail não são enviados.');
  }

  async send(m: MailMessage) {
    const to = [...new Set(m.to.map((e) => e.trim().toLowerCase()).filter(Boolean))];
    if (!to.length) return;
    const from = m.fromName ? { name: cleanName(m.fromName), address: addressOf(this.from) } : this.from;

    if (!this.transport) {
      // Em desenvolvimento, guarda o e-mail para conferir no navegador (storage/ fica fora do Git).
      if (this.dev) {
        const dir = join('storage', 'mails');
        mkdirSync(dir, { recursive: true });
        const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.html`);
        writeFileSync(file, `<!-- Para: ${to.join(', ')} | Assunto: ${m.subject} -->\n${m.html}`);
        this.log.log(`E-mail salvo (sem SMTP): ${file}`);
      }
      return;
    }
    await this.transport.sendMail({ from, to, subject: m.subject, html: m.html, text: m.text });
  }
}
