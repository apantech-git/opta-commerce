import { esc } from './chat-email.js';

/**
 * E-mail de aviso para a loja (ex.: assinatura cancelada pelo cliente): título,
 * contexto, uma tabela de dados e um botão para o painel. Mesmo visual do aviso de mensagem.
 */
export type NoticeEmail = {
  storeName: string;
  heading: string;
  intro: string;
  rows: [string, string][];
  link: { href: string; label: string };
  footer: string;
};

export function renderNoticeEmail(e: NoticeEmail) {
  const text = [e.heading, e.intro, '', ...e.rows.map(([k, v]) => `${k}: ${v}`), '', `${e.link.label}: ${e.link.href}`, '', e.footer].join('\n');

  const html = `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(e.heading)}</title></head>
<body style="margin:0;padding:0;background:#f1f2f4;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#17181c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f2f4;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;border:1px solid #e3e5e9">
<tr><td style="padding:28px 28px 8px">
<p style="margin:0 0 6px;font-size:13px;color:#6b6f78">${esc(e.storeName)}</p>
<h1 style="margin:0 0 8px;font-size:21px;line-height:1.3;font-weight:600">${esc(e.heading)}</h1>
<p style="margin:0;font-size:15px;line-height:1.5;color:#3d4048">${esc(e.intro)}</p>
</td></tr>
<tr><td style="padding:18px 28px 4px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.45">
${e.rows
  .map(
    ([k, v]) =>
      `<tr><td style="padding:4px 12px 4px 0;color:#6b6f78;white-space:nowrap;vertical-align:top;width:1%">${esc(k)}</td><td style="padding:4px 0;color:#17181c">${esc(v)}</td></tr>`,
  )
  .join('\n')}
</table>
</td></tr>
<tr><td style="padding:18px 28px 26px">
<a href="${esc(e.link.href)}" style="display:inline-block;background:#17181c;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:999px">${esc(e.link.label)}</a>
</td></tr>
</table>
<p style="max-width:560px;margin:14px auto 0;font-size:12px;line-height:1.5;color:#7b7f88">${esc(e.footer)}</p>
</td></tr>
</table>
</body>
</html>`;

  return { html, text };
}
