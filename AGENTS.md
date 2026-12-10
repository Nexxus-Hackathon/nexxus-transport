# Lotação dos ônibus (nome provisório)

Mostra, no ponto e antes do embarque, quão cheios estão os próximos ônibus. A contagem é feita dentro do ônibus por um contador com câmera que envia só números, nunca imagens; a API guarda as contagens e as publica na tela do ponto, no painel da operadora e em um feed GTFS-Realtime.

Este repositório é público. Aqui fica só o que descreve o projeto e ensina a trabalhar no código. Pendências, quem faz o quê, prazos, pitch e anotações do time ficam na pasta `interno/`, que é outro repositório (privado) e não é versionada aqui: ver Material do time.

## Como rodar

Só é preciso ter Docker. Nada de Node na máquina.

```bash
cp .env.example .env                              # uma vez
docker compose up -d --build                      # sobe tudo: front em :8080, API em :3000/api
docker compose -f docker-compose.dev.yml up       # desenvolvimento com recarga automática: front em :5173, API em :3000/api
docker compose -f docker-compose.dev.yml run --rm dev npm run typecheck
docker compose -f docker-compose.dev.yml run --rm dev npm test     # testes do front e da API
docker compose logs -f api                        # ver o que a API está fazendo
docker compose down                               # derruba tudo
```

Configuração fica no `.env` da raiz; o modelo é `.env.example`. Mudou o `.env`, rode `docker compose up -d --build` de novo.

O banco é opcional e liga no `.env`: `db` em `COMPOSE_PROFILES` e o endereço em `DATABASE_URL`. Sem ele, a API guarda os dados em memória. `GET /api/health` diz qual dos dois está valendo.

Quem tiver Node 22+ também pode rodar direto: `npm install`, depois `npm run dev` (front e API), `npm run dev:mock` (só o front, com dados de exemplo), `npm run typecheck`, `npm test`.

O contador a bordo é Python e roda fora do Docker, na placa ou em qualquer computador:

```bash
python3 -m unittest discover -s edge -t edge                                              # testes do contador
cd edge && python3 -m counter --source synthetic --api http://localhost:3000/api          # pessoas inventadas, sem câmera
```

As telas ficam em `#/painel` (operadora) e `#/ponto/<id do ponto>` (tela do ponto, por exemplo `#/ponto/terminal`). `POST /api/dev/reset` zera as contagens e recomeça o relógio da demo.

Antes de dizer que uma mudança está pronta: conferir tipos, rodar os testes e abrir a tela para ver.

## Estrutura

```
packages/contract   Formato dos dados (types.ts), validação dos pedidos (validate.ts), regras de lotação (occupancy.ts),
                    simulação da demo (simulation.ts) e a linha de exemplo (fixtures/)
apps/api            NestJS. Responde no formato do contrato. Contagens em memória ou no PostgreSQL (counts.store.ts)
apps/web            React + Vite + TypeScript. O front: painel da operadora e tela do ponto
edge/               Contador a bordo, em Python: detector, rastreador, linha de contagem, fila em disco e envio. Ver edge/README.md
deploy/vm/          Caddyfile e scripts de deploy da máquina que serve a demo pública. Ver docs/DEPLOY.md
docs/               Guia de deploy e capturas de tela do README
.agents/skills/     Skills do time no formato SKILL.md, lidas por Codex, Antigravity e outros agentes
.claude/skills/     Uma entrada por skill de .agents/skills/, só para o Claude Code achá-la
.github/workflows/  CI rápido em todo PR (tipos, testes e build), Docker só quando a infra muda, e deploy por SSH
interno/            Material do time. Outro repositório, fora do git deste: pode não existir na sua máquina
```

Dentro de `apps/web/src`:

- `api/` é o único lugar que busca dados. `index.ts` escolhe entre `mock.ts` (exemplo no navegador) e `http.ts` (API).
- `i18n/` tem os textos da interface: `pt.ts` (forma de referência) e `en.ts`. `useI18n()` devolve os textos (`t`), o idioma e como trocá-lo.
- `components/` tem as telas: `OperatorPanel.tsx` (painel) e `StopDisplay.tsx` (tela do ponto). `OccupancyBar.tsx` é como a lotação aparece em todas elas: texto, barra de quatro segmentos e cor.
- `lib/route.ts` decide a tela pelo endereço (`#/painel`, `#/ponto/<id>`).
- `lib/` tem as funções puras (formatação, cálculo), cada uma com teste.

## Dado novo, do contrato à tela

1. O formato em `packages/contract/src/types.ts`; se há corpo de pedido, a validação em `validate.ts`; dados de exemplo em `fixtures/`.
2. A rota em `apps/api/src/controllers.ts`, respondendo nesse formato.
3. A função em `apps/web/src/api/index.ts` (interface), `mock.ts` (exemplo) e `http.ts` (chamada real).
4. A tela usa `api.<função>` com `useQuery` ou `useMutation`.

Os passos 2 e 3 andam em paralelo, por pessoas diferentes: é para isso que o contrato existe.

## Especificação antes do código

Funcionalidade nova, ou mudança no que a tela mostra ou no contrato, começa por uma spec curta. A spec fica no material do time, em `specs/<nome>.md` na pasta do evento em andamento, e não vem para este repositório: aqui ela aparece como contrato e testes. Correção que não muda comportamento nem contrato não precisa de spec.

1. A skill `especificar` escreve o rascunho a partir do pedido ou do item das pendências do time. Alguém do time aprova antes de qualquer código.
2. O contrato da spec entra primeiro (passo 1 de "Dado novo"), de preferência num PR próprio, para front e API seguirem em paralelo.
3. Cada cenário de Comportamento vira pelo menos um teste, com o nome do cenário.
4. Mudou o comportamento depois: a spec muda no material do time, e os testes mudam no mesmo PR do código.

## Material do time

O time guarda pendências, notas do evento e o roteiro da demo no repositório privado `hackathons-interno`, clonado na pasta `interno/` (ignorada pelo git daqui). Quem é do time clona uma vez, de dentro desta pasta:

```bash
git clone https://github.com/Nexxus-Hackathon/hackathons-interno.git interno
```

- Se `interno/` existir, leia o `AGENTS.md` de lá antes de começar: ele diz onde estão as pendências e as notas do evento em andamento.
- Em sessão de agente na nuvem a pasta `interno/` não existe: o repositório privado, quando foi adicionado à sessão, fica ao lado deste, em `../hackathons-interno`. Procure lá e leia o `AGENTS.md` dele.
- Se não estiver em nenhum dos dois lugares, trabalhe só com o que está neste repositório e avise que não viu as pendências do time.
- A busca de arquivos ignora `interno/`, porque a pasta está no `.gitignore`: abra os arquivos de lá pelo caminho.
- Nada de `interno/` é copiado para cá: nem para código, comentários e documentos, nem para mensagens de commit e descrições de pull request.

## O que este repositório mostra

Quem avalia o projeto lê o código, os documentos, os commits, os pull requests e as issues.

- Documentos daqui descrevem o projeto como ele é: o que faz, como rodar, arquitetura, origem dos dados. Limitações entram em uma seção curta do `README.md`, como fato, sem a história de como se chegou nelas.
- Comentário de código explica o que o código faz e por quê. Não registra tentativa que deu errado, número antigo nem discussão.
- Mensagem de commit e descrição de pull request dizem o que mudou e como conferir.
- Lista de pendências, plano B, respostas para a arguição e anotação de dificuldade vão para `interno/`.
- O CI recusa arquivo interno versionado aqui (`ci.yml`, passo "Nada interno no repositório").

## Convenções

- Código, nomes de campos e de arquivos em inglês; comentários em português. Texto de interface em português e inglês (`i18n/`), frases diretas.
- TypeScript estrito. Sem `any`.
- Dados do servidor via TanStack Query (`useQuery`, `useMutation`). Estado de tela com `useState`.
- CSS puro em `styles.css`, classes no estilo `bloco__elemento--variação`, cores e medidas nas variáveis do topo. Não adicionar biblioteca de componentes sem combinar com o time.
- Função pura nova em `lib/` ganha teste em `*.test.ts`. Rota nova ganha teste em `apps/api/src/*.test.ts`.
- A lotação nunca aparece só como cor: sempre com o texto do nível.
- O contador (`edge/`) precisa rodar no Python 3.7 da placa: nada de sintaxe mais nova (o CI confere com o `vermin`). Fora de `detector.py` e `sources.py`, só a biblioteca padrão. Os testes são `unittest`, com o nome do cenário na primeira linha da docstring.
- Imagem nunca sai do contador nem é gravada, a não ser o quadro de calibração (`--preview`), que fica no aparelho e vem desligado.
- Teste do CI roda em segundos, sem rede, banco nem navegador. O CI de PR leva cerca de um minuto e precisa continuar assim; o que for lento fica fora dele (como `docker.yml`, que só roda quando a infra muda).
- Toda dependência de fora (API de terceiros, modelo de IA) tem tempo máximo e uma resposta reserva.
- Commits pequenos, mensagem em português dizendo o que mudou. O trabalho entra por branch e pull request; ninguém empurra direto na `main`.
- Chaves e senhas nunca no repositório. Variável `VITE_*` vai para o navegador: não colocar segredo nela.
- A linha `Co-Authored-By` em commit feito com agente fica a critério de quem pede: cada um configura no próprio agente, e o agente não põe nem tira a linha por conta própria. Quem pediu a mudança revisa e responde por ela. O uso de IA é declarado no `README.md`, para o projeto inteiro.

## Como o repositório funciona

- `@app/contract` é lido como fonte pelo front (alias no `vite.config.ts`) e como `dist/` pela API. Depois de mexer no contrato, a API só enxerga a mudança após `npm run build -w @app/contract` (os scripts `dev`, `typecheck`, `test` e `build` da raiz fazem isso antes).
- Os Dockerfiles do front e da API usam a raiz do repositório como contexto, por causa do pacote de contrato. Pacote novo em `packages/` precisa entrar nos dois.
- Variáveis `VITE_*` entram no JavaScript na hora do build: mudou uma, é preciso `--build`.
- O Docker de desenvolvimento guarda `node_modules` num volume. Mudou dependência e algo ficou estranho: `docker compose -f docker-compose.dev.yml down -v` e suba de novo.
- Sem `DATABASE_URL`, os dados ficam em memória e somem quando a API reinicia (em desenvolvimento, a cada arquivo da API salvo).
- A tabela do banco é criada pela própria API ao subir (`counts.store.ts`). Mudou uma coluna, a tabela antiga não muda sozinha: em desenvolvimento, `down -v` apaga o banco; na máquina da demo, altere a tabela à mão.
- A linha, os pontos e os dois ônibus são de exemplo e moram em `packages/contract/src/fixtures/network.ts`. Posição e minutos até o ponto vêm da simulação do contrato; só a lotação pode vir de um contador de verdade. Ônibus que nunca enviou contagem aparece com lotação simulada e marcado como tal; ônibus cujo contador parou de enviar aparece como "sem dado recente".
- A lotação de um ônibus é a soma das contagens recebidas, sem deixar o total ficar negativo. Evento com `id` repetido é ignorado, então o contador pode reenviar à vontade.
- `VEHICLE_CAPACITY` troca lugares e capacidade de um ônibus sem mexer no código: serve para a demo com poucas pessoas passando por uma porta.
- Na máquina da demo só o front é publicado para fora, escutando só em 127.0.0.1 (`WEB_BIND`) atrás do Caddy; a API (`127.0.0.1:3000`) só responde na própria máquina e o banco não publica porta. O `deploy.sh` recusa subir sem `COUNTER_TOKEN`.
