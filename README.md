# Template de hackathon

Ponto de partida para qualquer hackathon do time: front, API, banco opcional, Docker, CI e deploy. Sobe com um comando e já funciona de ponta a ponta com um exemplo, que você troca pelo desafio.

O material do time (playbook, pendências, pitch, notas e lições de cada evento) não fica aqui: mora no repositório privado `hackathons-interno`, clonado na pasta `interno/`. O repositório do projeto é público e é o que o avaliador abre.

## Começar

Só é preciso ter Docker.

1. No GitHub: **Use this template** (em Settings do repositório do template, marque *Template repository* uma vez) e clone o repositório novo.
2. Suba:

   ```bash
   cp .env.example .env
   docker compose up -d --build
   ```

3. Abra http://localhost:8080. A API responde em http://localhost:3000/api/health.

Para desenvolver com recarga automática:

```bash
docker compose -f docker-compose.dev.yml up
```

Front em http://localhost:5173. Os outros comandos do dia a dia estão no [`AGENTS.md`](AGENTS.md).

## O que vem dentro

```
packages/contract   O formato dos dados entre front e API, com dados de exemplo
apps/web            Front: React, Vite, TypeScript, TanStack Query, textos em português e inglês
apps/api            API: NestJS, dados em memória ou PostgreSQL
deploy/vm           Script de deploy e Caddyfile da máquina da demo
.github/workflows   CI rápido, teste do Docker quando a infra muda e deploy por SSH
.agents/skills      Skills do time, lidas por qualquer agente (o Claude Code acha pela entrada em .claude/skills)
docs                Deploy e modelo de README do projeto
AGENTS.md           Guia do repositório para o time e para os agentes de código
```

| Ideia | Como funciona |
|---|---|
| **Contrato primeiro** | Front e API combinam os formatos em `packages/contract`. O front trabalha em cima do exemplo (`VITE_API_MODE=mock`) enquanto a API não existe; depois troca para a API sem mudar nenhuma tela. |
| **Banco opcional** | O PostgreSQL liga no `.env` (`COMPOSE_PROFILES=db`). Sem ele, a API guarda os dados em memória. |
| **Demo a um comando** | `POST /api/dev/reset` volta aos dados iniciais. `GET /api/health` diz se os dados estão no banco ou em memória. |
| **Mesmo ambiente para todos** | Tudo roda no Docker, inclusive testes e conferência de tipos. Funciona igual em Windows, macOS e Linux. |
| **Deploy pronto** | Um script na máquina (`deploy/vm/deploy.sh`), com Caddy e HTTPS automático, e um workflow que o dispara pelo GitHub. |

## Ligar o banco

No `.env`:

```
COMPOSE_PROFILES=db
DATABASE_URL=postgresql://app:app@db:5432/app
```

Depois `docker compose up -d --build`. O `health` passa a responder `{"ok":true,"data":"postgres"}`.

## Material do time

De dentro da pasta do projeto, uma vez por pessoa:

```bash
git clone https://github.com/Gabrielhyds/hackathons-interno.git interno
```

A pasta `interno/` está no `.gitignore`: aparece no editor ao lado do código, mas nada dela entra neste repositório. O `README.md` de lá explica como abrir a pasta de um evento novo.

Com agente de código:

- **Instruções:** o [`AGENTS.md`](AGENTS.md) é lido sozinho pelo Claude Code (v2.1.277 ou mais novo, sem `CLAUDE.md` no projeto), Codex, Antigravity, Copilot e Cursor. No Gemini CLI, aponte `context.fileName` para `AGENTS.md` em `.gemini/settings.json`.
- **Linha `Co-Authored-By` nos commits:** fica a critério de cada um. No Claude Code ela vem ligada; para tirar, ponha `{"attribution": {"commit": "", "pr": ""}}` no seu `~/.claude/settings.json`. Esse arquivo vale só na sua máquina: sessão na nuvem não lê.
- **Na sua máquina**, ele lê e edita `interno/` e faz push com o seu git, desde que você tenha clonado a pasta e tenha acesso de escrita ao repositório privado.
- **Em sessão na nuvem**, a pasta `interno/` não existe. Adicione o repositório `hackathons-interno` à sessão, com permissão de escrita; ele fica ao lado do projeto. Sem isso, o agente não vê as pendências do time.
- Ele não atualiza as notas sozinho em toda tarefa: quando importar, peça.

Os detalhes estão em "Trabalhar com agentes de código", no `README.md` de lá.

## Primeira hora do hackathon

O passo a passo completo, do dia anterior até a entrega, está em `interno/PLAYBOOK.md`. O começo:

1. Clone o material do time em `interno/` e abra a pasta do evento a partir de `interno/modelos`.
2. Preencha `interno/<evento>/notas.md`: o problema, quem faz o quê, o horário de congelamento.
3. Escreva a spec da história da demo (skill `especificar`; ela fica no material do time) e feche o contrato a partir dela: troque o exemplo `Item` em `packages/contract/src/types.ts` pelos tipos do desafio, com dados de exemplo em `fixtures/`.
4. Front e API seguem em paralelo (seções "Dado novo, do contrato à tela" e "Especificação antes do código", no [`AGENTS.md`](AGENTS.md)).
5. Suba o ambiente público no primeiro dia ([`docs/DEPLOY.md`](docs/DEPLOY.md)).

## Antes de submeter

O repositório do projeto é lido por quem avalia. No fim:

1. O README do projeto entra no lugar deste: o modelo está em [`docs/modelos/README.md`](docs/modelos/README.md).
2. Nada do template sobrando. Este comando não deve devolver nada:

   ```bash
   git grep -n "PREENCHER\|FILL IN"
   ```

3. Nada interno versionado: o CI confere a cada PR (passo "Nada interno no repositório").

## Trocar o nome

O template usa nomes neutros, que podem ficar como estão: os pacotes são `@app/*` e o repositório é `hackathon-app` no `package.json`. O nome que aparece para o usuário está em `apps/web/index.html` e em `apps/web/src/i18n/`.

## Rotas do exemplo

| Método | Rota | O que faz |
|---|---|---|
| GET | `/api/health` | Diz se a API está no ar e onde guarda os dados |
| GET | `/api/items` | Lista os itens, do mais novo para o mais antigo |
| POST | `/api/items` | Cria um item (`title`, `description` opcional) |
| PATCH | `/api/items/:id` | Marca como `open` ou `done` |
| POST | `/api/dev/seed` | Grava os dados de exemplo que faltam |
| POST | `/api/dev/reset` | Apaga tudo e volta aos dados de exemplo |

As duas últimas desligam com `DEV_ROUTES=0`.

## Licença

[MIT](LICENSE). Preencha o ano e o nome do time.
