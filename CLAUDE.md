# Opta Commerce

Contexto do projeto para o Claude Code. Idioma de trabalho: **português**.

## Produto

Plataforma SaaS multi-loja (multi-tenant) da Apantech para pequenos e médios lojistas brasileiros, de qualquer segmento. É **gratuita para o lojista**: a Apantech ganha **2% sobre o valor bruto** de cada venda, retidos por split no gateway.

Duas frentes sobre os mesmos dados, via uma única API:
- **Opta Dashboard**: painel do lojista (pedidos, produtos, estoque, clientes, aparência da loja, configurações).
- **Loja virtual**: site do consumidor final com a identidade visual da marca (tema configurável, domínio próprio).

Princípios: uma fonte de verdade; marca do lojista em primeiro lugar; simples para começar.

Documento de conceito completo (decisões, módulos, plano): https://claude.ai/artifact/W2ekAL3sE9TyvVctj3Z2Ha
Protótipo visual do Dashboard (preto e branco, cores ainda a definir): https://claude.ai/artifact/H5qVvKHFUaXL2YkrefPEF4

### Decisões tomadas

- **Infra:** VPS Hostinger com Docker Compose e Caddy. Foi escolhida de propósito em vez de Cloudflare (Workers/D1); não migrar.
- **Stack:** TypeScript em tudo, NestJS + MongoDB na API, Next.js na loja, React + Vite no Dashboard, Redis + BullMQ para filas.
- **Gateway:** Asaas. Cada lojista é uma subconta criada pela API. O split percentual do Asaas incide sobre o **líquido**, então a API calcula 2% do bruto em reais e envia como **split de valor fixo**. O código de pagamento fica atrás de uma camada própria, para trocar ou somar gateways depois.
- **Pagamento no MVP:** Pix e cartão (boleto depois). Nenhum dado de cartão passa pelos nossos servidores (o gateway tokeniza).
- **Frete:** Melhor Envio (Correios e transportadoras).
- **Loja piloto:** Illuminare (@meu.lume), vendendo de verdade no fim do mês.
- **Time e prazo:** 1 desenvolvedor, 4 semanas até produção.
- **Conta do cliente na loja:** obrigatória para finalizar a compra (a sacola fica no navegador). Cadastro por e-mail com aceite dos termos e da política de privacidade, ou login com Google/Facebook pela API (`/v1/public/customer-auth`, um endereço de retorno para todas as lojas). A conta mora no cadastro de clientes da loja (`customers`), visível no Dashboard; cada loja tem as suas contas.
- **Administração da plataforma (equipe da Opta):** usuário com `platformRole: admin`, criado só pelo comando `create-admin` (nunca pela API). Entra numa sessão sem loja (`/admin` no Dashboard, `/v1/admin/*` na API) com todas as lojas: vendas, comissão, configuração, pagamentos e o que pede atenção. Só lê e suspende/reativa lojas; não mexe nos dados de uma loja. As rotas de loja recusam a sessão da plataforma.
- **Mensagens (chat):** duas caixas, sem tempo real (o painel e o site consultam de tempos em tempos): cliente logado no site ↔ loja (`/mensagens` na loja virtual, exige conta) e loja ↔ Opta (`/mensagens` no painel, `/admin/mensagens` na Opta). Cada conversa nova e cada resposta a quem já tinha lido tudo manda e-mail ao outro lado (SMTP, `SMTP_*` no api.env; sem SMTP, nada sai e o chat funciona igual). A loja recebe no e-mail de contato dela ou, sem ele, no dos donos; a Opta no `SUPPORT_EMAIL` ou nos administradores.
- **Fora do MVP:** cupons, métricas de redes sociais (o Pixel da Meta entra), segundo tema, NF-e de venda, boleto, marketplaces.
- **Em aberto:** validar com o contador o código de serviço, ISS e a NFS-e mensal da comissão (não bloqueia o desenvolvimento).

## Regras de domínio e código

- **Dinheiro sempre em centavos inteiros** (`Cents` em `@opta/shared`). Nunca usar float para valores.
- **Comissão:** use `platformFee()` de `@opta/shared` (2% do bruto, arredondado ao centavo).
- **Multi-tenant:** toda coleção tem `storeId` indexado, e todo acesso a dados filtra por `storeId` na camada de acesso. Isolamento entre lojas deve ter teste automatizado.
- **MongoDB em replica set** (inclusive local), para usar transações (pedido + estoque juntos).
- **Baixa de estoque atômica:** `$inc` com condição de saldo (`{ stock: { $gte: qty } }`) para nunca vender o que não tem. Reserva de estoque ao criar o pedido, liberada se o Pix expirar.
- Fluxo de compra: pedido "aguardando pagamento" com reserva, depois cobrança no Asaas, depois webhook de pagamento aprovado (pedido "pago" e baixa definitiva), e o Dashboard é notificado em tempo real (SSE/WebSocket).
- Logs de auditoria em pedidos e estoque. LGPD: consentimento e exclusão de dados do consumidor.
- Segredos nunca no Git: use os arquivos `*.env.example` como modelo.

## Monorepo (pnpm workspaces)

```
apps/storefront/   Loja, Next.js (App Router, Tailwind)     :3000
apps/dashboard/    Dashboard, React + Vite                   :5173 (proxy de /v1 para a API)
apps/api/          API, NestJS + Mongoose                    :3333 (prefixo /v1; /health sem prefixo)
packages/shared/   @opta/shared: tipos e regras comuns (build com tsc para dist/)
infra/             Compose dev e prod, Caddy, scripts da VPS
```

O `apps/api/AGENTS.md` e o `apps/storefront/AGENTS.md` trazem orientações das versões novas de NestJS e Next.js; leia antes de mexer nesses apps.

## Comandos

```bash
pnpm install
pnpm db:up            # MongoDB (replica set rs0) + Redis via Docker Desktop
pnpm dev              # shared + api + dashboard + loja juntos
pnpm dev:api          # ou um app por vez (dev:dashboard, dev:storefront)
pnpm typecheck
pnpm test             # vitest
pnpm build
pnpm db:down
```

Env local da API: `apps/api/.env` (copiado de `.env.example`; `MONGODB_URI=mongodb://localhost:27017/opta?replicaSet=rs0&directConnection=true`).

No Windows, o Docker Desktop precisa estar aberto antes do `pnpm db:up`.

## Infraestrutura (produção)

- **VPS Hostinger:** Ubuntu 22.04, 2 vCPU, 8 GB RAM (IP no `~/.ssh/config` do dev, host `opta`).
- **Acesso:** somente por chave SSH (`~/.ssh/id_ed25519_apantech`). Atalhos no `~/.ssh/config`: `ssh opta` (usuário `deploy`, grupo docker) e `ssh opta-root`. Login por senha desativado. O usuário `deploy` não tem senha de sudo; tarefas de root vão por `ssh opta-root`.
- **Domínios** (DNS na Hostinger, registros A `serv` e `*.serv`):
  - `https://dash.optacommerce.com.br`: Dashboard; a API fica no mesmo host em `/v1` e `/health`. `serv.optacommerce.com.br` continua atendendo igual (`PLATFORM_ALIAS`).
  - `https://illuminare.serv.optacommerce.com.br`: loja piloto. Outras lojas: `<loja>.serv.optacommerce.com.br`, e domínio próprio depois (on-demand TLS no Caddy).
  - `optacommerce.com.br` (raiz) é reservado para o site de apresentação; não usar.
- **HTTPS:** Caddy com Let's Encrypt (e-mail ACME em `infra/.env` na VPS).
- **Stack em produção** (`infra/docker-compose.prod.yml`): caddy (serve o build do Dashboard e faz proxy), api, storefront, mongo (replica set com auth e keyfile, sem porta exposta), redis (com senha, sem porta exposta).
- **Segredos na VPS:** `infra/.env`, `infra/api.env` e `infra/secrets/mongo-keyfile`, gerados por `infra/scripts/init-secrets.sh`. Nunca commitar.
- **Deploy:**
  ```bash
  ssh opta
  cd ~/opta-commerce && git pull
  cd infra && docker compose -f docker-compose.prod.yml --env-file .env up -d --build
  ```
- Repositório: https://github.com/apantech-git/opta-commerce (a VPS clona com uma deploy key só de leitura).

## Plano de 4 semanas

1. **Semana 1, base:** repositório, VPS no ar, login, cadastro de loja (multi-tenant), produtos com variações e estoque no Dashboard.
2. **Semana 2, loja:** tema único configurável (logo, cores, banner), home, catálogo com busca, página de produto, carrinho.
3. **Semana 3, dinheiro:** checkout Pix e cartão no Asaas, split da comissão, subconta do lojista, webhooks, pedidos e baixa de estoque no Dashboard.
4. **Semana 4, entrega:** frete Melhor Envio, e-mails de pedido, domínio próprio com HTTPS, extrato de comissões, testes com a Illuminare e produção.

Risco de prazo: aprovação das contas Asaas (subcontas) e Melhor Envio pode levar dias; abrir as duas já na semana 1.

### Status (05/12/2026)

Feito:
- Monorepo criado; typecheck, testes e build passando.
- Docker local com Mongo e Redis funcionando.
- VPS configurada (Docker, firewall, swap, só chave SSH).
- Produção no ar com HTTPS nos dois domínios; `/health` responde `{"status":"ok","mongo":"up"}`.

**Próximo passo:** modelos e módulos da API para lojas (store, com `storeId` em tudo), usuários e login, produtos com variações e estoque; depois as telas correspondentes no Dashboard seguindo o protótipo.
