---
name: publicar-opta
description: Publica o Opta Commerce. Confere o código, faz o commit na main, envia ao GitHub, faz o deploy na VPS e verifica a produção. Só roda quando o usuário digita /publicar-opta.
disable-model-invocation: true
argument-hint: "[mensagem ou resumo opcional do que está sendo publicado]"
---

# Publicar o Opta Commerce

Ao digitar `/publicar-opta`, o usuário autoriza o commit, o push e o deploy das mudanças que estão na pasta agora. Siga as etapas na ordem. Se uma delas falhar, pare e explique: nunca publique pela metade.

Fale com o usuário em português, de forma direta. O argumento, se houver, é o resumo do que está sendo publicado (`$ARGUMENTS`).

## 1. Conferir o estado

- Rode `git status --short` e `git branch --show-current` na raiz do repositório.
- **Branch:** os commits vão direto para a `main`. Branch é só para mudanças grandes. Se estiver em outro branch, pergunte antes se é para levar esse branch para a `main`. Não faça o merge por conta própria.
- **Nada mudou:** se não houver nada para commitar e a `main` local já estiver igual à `origin/main`, diga isso e pare.
- **Mudanças estranhas:** se houver arquivos alterados que você não reconhece desta conversa, mostre a lista e pergunte se entram na publicação.

## 2. Segredos ficam de fora

Nunca coloque no commit:

- `.env`, `.env.local` ou qualquer `.env` real. Os modelos `*.env.example` podem.
- `infra/.env`, `infra/api.env` e `infra/secrets/`.
- `apps/api/storage/`, onde ficam as fotos enviadas no ambiente local.
- Chaves, tokens e senhas.

Depois do `git add`, confira a lista com `git diff --cached --name-only`. Procure também por valores sensíveis no conteúdo:

```bash
git diff --cached | grep -E "^\+.*(SECRET|PASSWORD|API_KEY|TOKEN|OBSERVE_APP)[A-Z_]*=.+"
```

Se aparecer um valor de verdade (não um campo vazio de exemplo), tire o arquivo do commit e avise.

## 3. Conferir o código

Rode só as conferências das partes que mudaram. Veja o que mudou com `git diff --name-only HEAD` e `git status --short`.

| Mudou em | Rodar |
| --- | --- |
| `apps/api/` | `pnpm --filter @opta/api typecheck`, `lint` e `test` |
| `apps/dashboard/` | `pnpm --filter @opta/dashboard typecheck`, `lint` e `build` |
| `apps/storefront/` | `pnpm --filter @opta/storefront typecheck`, `lint` e `build` |
| `packages/shared/` | todas as anteriores |

Os testes da API precisam do Mongo local. Se o container `opta-dev-mongo-1` não estiver de pé (`docker ps`), rode `pnpm db:up` antes.

Se algo falhar, mostre o erro e pare. Não publique com teste quebrando.

## 4. Commit

- **Mensagem:** em português. Um título curto que diz o que mudou para quem usa e, abaixo, tópicos com os pontos principais. Siga o estilo do `git log --oneline -10`.
- **Assinatura:** termine a mensagem com as linhas de atribuição que o Claude Code indicar na conversa.
- **Hooks:** não use `--no-verify` nem pule hooks.

## 5. Push

```bash
git push origin main
```

Se o push for recusado porque a `origin/main` andou, rode `git pull --ff-only` e repita. Se não der para avançar sem merge, pare e pergunte.

## 6. Deploy na VPS

A VPS é acessada pelo atalho `ssh opta`: usuário `deploy`, só com chave. O repositório lá fica em `~/opta-commerce`, no branch `main`.

1. **Conferir a VPS:** rode `git status --short` lá. Se houver mudanças locais na VPS, pare e avise: alguém mexeu direto no servidor.
2. **Atualizar:** rode `git pull --ff-only`.
3. **Escolher os serviços:** reconstrua só o que mudou.

| Mudou em | Serviços |
| --- | --- |
| `apps/api/` | `api` |
| `apps/dashboard/` ou `infra/caddy/` | `caddy`, que traz o build da Dashboard |
| `apps/storefront/` | `storefront` |
| `packages/shared/` | `api`, `caddy` e `storefront` |
| `infra/docker-compose.prod.yml` | todos (sem lista de serviços) |

4. **Subir:**

```bash
ssh -o BatchMode=yes opta 'cd ~/opta-commerce && git pull -q --ff-only && git log --oneline -1 && cd infra && docker compose -f docker-compose.prod.yml --env-file .env up -d --build <serviços>'
```

O build pode levar alguns minutos. Use um timeout longo.

**Variável nova no `api.env`:** se a mudança trouxe uma variável nova e obrigatória, a API não sobe sem ela. Antes do deploy, avise o usuário e combine como preenchê-la. Variáveis secretas são geradas na própria VPS (veja `infra/scripts/init-secrets.sh`) e nunca são exibidas nem copiadas pela conversa sem autorização.

## 7. Verificar a produção

Espere alguns segundos e confira:

```bash
B=https://dash.optacommerce.com.br
curl -s $B/health                                   # {"status":"ok","mongo":"up"}
curl -s -o /dev/null -w "%{http_code}\n" $B/        # 200
curl -s -o /dev/null -w "%{http_code}\n" $B/v1/stock  # 401 (protegida, sem login)
ssh opta 'docker ps --format "{{.Names}} {{.Status}}"; docker logs opta-api-1 2>&1 | grep -iE "error" | tail -5'
```

- **DNS:** se o DNS da máquina local ainda não resolver o domínio, use `--resolve dash.optacommerce.com.br:443:<IP da VPS>`. O IP está no `~/.ssh/config`, no host `opta`.
- **Telas novas:** para confirmar que o código novo foi publicado, procure no arquivo JS principal um texto que só existe nelas:

```bash
JS=$(curl -s $B/ | grep -oE '/assets/index-[^"]+\.js' | head -1); curl -s "$B$JS" | grep -c "<texto novo>"
```

- **Loja:** se a loja mudou, confira também `https://illuminare.serv.optacommerce.com.br`.

Se algo der errado depois do deploy, mostre os logs e proponha a correção. Não reverta sozinho: pergunte antes.

## 8. Relatório

Responda em poucas linhas:

- **Commit:** o hash e o título.
- **Publicado:** quais serviços subiram.
- **Conferências:** o resultado de cada uma, com números (testes que passaram, códigos HTTP).
- **Pendências:** algo que o usuário precise fazer, se houver.

## Nunca

- Encerrar processos que o usuário possa estar usando, como o navegador dele ou o `pnpm dev`.
- Exibir ou copiar segredos.
- Usar `push --force` ou reescrever o histórico da `main`.
- Rodar `docker compose down` ou apagar volumes (`mongo-data`, `redis-data`, `uploads`). Os dados da produção ficam neles.
