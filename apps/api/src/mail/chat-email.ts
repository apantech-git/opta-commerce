/**
 * E-mail de aviso de mensagem: quem mandou, quando, sobre o quê, o texto e um
 * botão para responder no lugar certo (painel ou site da loja). HTML simples,
 * em tabelas e estilos inline, porque é o que os leitores de e-mail entendem.
 */

export type ChatEmail = {
  /** Frase do topo: "Nova mensagem de Maria", "A Illuminare respondeu". */
  heading: string;
  /** Linha abaixo do título, com o contexto. */
  intro: string;
  sender: { name: string; email?: string };
  storeName: string;
  subject: string;
  topic: string;
  orderNumber?: number | null;
  sentAt: Date;
  text: string;
  link: { href: string; label: string };
  /** Rodapé: por que a pessoa recebeu o e-mail. */
  footer: string;
};

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** "18/12/2026 às 10:42 (horário de Brasília)". */
export function brDateTime(d: Date) {
  const date = d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const time = d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  return `${date} às ${time} (horário de Brasília)`;
}

export function renderChatEmail(e: ChatEmail) {
  const when = brDateTime(e.sentAt);
  const from = e.sender.email ? `${e.sender.name} <${e.sender.email}>` : e.sender.name;
  const rows: [string, string][] = [
    ['De', from],
    ['Loja', e.storeName],
    ['Assunto', e.subject],
    ['Tipo', e.topic],
    ...(e.orderNumber ? ([['Pedido', `#${e.orderNumber}`]] as [string, string][]) : []),
    ['Enviada em', when],
  ];

  const text = [
    e.heading,
    e.intro,
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    e.text,
    '',
    `${e.link.label}: ${e.link.href}`,
    '',
    e.footer,
  ].join('\n');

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
${rows
  .map(
    ([k, v]) =>
      `<tr><td style="padding:4px 12px 4px 0;color:#6b6f78;white-space:nowrap;vertical-align:top;width:1%">${esc(k)}</td><td style="padding:4px 0;color:#17181c">${esc(v)}</td></tr>`,
  )
  .join('\n')}
</table>
</td></tr>
<tr><td style="padding:14px 28px 6px">
<div style="background:#f6f7f9;border-radius:10px;padding:16px 18px;font-size:15px;line-height:1.55;white-space:pre-wrap;word-break:break-word">${esc(e.text)}</div>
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
