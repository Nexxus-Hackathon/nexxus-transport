# Ambiente público

Como pôr a aplicação num endereço público, para a demo e a submissão.

O desenho: uma máquina Linux roda `docker compose up -d --build` com o `docker-compose.yml` da raiz. O Caddy fica na frente, cuida do HTTPS e repassa para o front (`127.0.0.1:<WEB_PORT>`). O nginx do front serve a página e repassa `/api` para a API. O banco, se ligado, só é alcançado pela API.

```
visitante ──HTTPS──▶ Caddy ──▶ web (nginx, 127.0.0.1:<WEB_PORT>) ──/api──▶ api ──▶ db
```

Quem administra a máquina faz as seções 1, 2 e 4 uma vez. Depois disso, o time publica pelo GitHub Actions (seção 3), sem entrar na máquina: a chave que o workflow usa só consegue rodar o deploy.

Valores usados neste guia:

| O quê | Valor |
|---|---|
| Usuário na máquina | `deploy`, no grupo `docker` |
| Pasta do repositório | `/home/deploy/nexxus-transport` |
| Portas | `WEB_PORT` e `API_PORT` livres na máquina, escolhidas no passo 1. O padrão do compose (8080 e 3000) serve só em máquina dedicada a este projeto |
| Domínio | o do time, ou o IP com hífens e `.sslip.io` no fim enquanto não houver domínio (`203.0.113.10` vira `203-0-113-10.sslip.io`) |

## 1. Preparar a máquina (uma vez, quem administra)

Uma máquina pequena com Ubuntu basta (1 vCPU e 2 GB de memória; o build do front é a parte que mais pede memória). Com um usuário que tenha sudo, instale o que faltar (pule o que já existir):

```bash
# Docker (script oficial) e Caddy
curl -fsSL https://get.docker.com | sudo sh
sudo apt-get install -y caddy

# Um usuário só para o deploy, que pode usar o Docker
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy
```

No firewall do provedor, abra só as portas 22, 80 e 443.

Escolha as portas do front e da API entre as livres. Esta lista mostra as que já estão em uso:

```bash
sudo ss -ltnp | awk 'NR>1 {print $4}' | sort -u
```

Como o usuário `deploy` (`sudo -iu deploy`):

```bash
git clone https://github.com/Nexxus-Hackathon/nexxus-transport.git nexxus-transport
cd nexxus-transport
cp .env.example .env
nano .env
bash deploy/vm/deploy.sh
```

No `.env` da máquina, antes de rodar o `deploy.sh` (o script recusa subir uma demo aberta, salvo com `ALLOW_OPEN_DEMO=1` em máquina de teste):

- `COUNTER_TOKEN` com um valor aleatório (por exemplo, `openssl rand -hex 24`);
- `DEV_ROUTES=0` (ou mantenha `1` usando o mesmo `COUNTER_TOKEN` para proteger o reset);
- `WEB_BIND=127.0.0.1`, para o front escutar só atrás do Caddy;
- `WEB_PORT` e `API_PORT` com as portas livres escolhidas acima (por exemplo, `WEB_PORT=8082` e `API_PORT=3002`). O `deploy.sh` confere o health na `WEB_PORT`;
- banco ligado (`COMPOSE_PROFILES=db` e `DATABASE_URL`) com `POSTGRES_PASSWORD` própria, para os dados não sumirem a cada deploy.

O nome do projeto do Compose é fixo (`nexxus-transport`, no `docker-compose.yml`): contêineres e volumes não se misturam com os de outra aplicação na mesma máquina.

O deploy termina com `No ar: {"ok":true,"data":"postgres"}`.

## 2. Domínio e HTTPS (uma vez, quem administra)

1. Aponte o registro A do domínio para o IP da máquina (com o sslip.io não há nada a registrar).
2. Acrescente ao Caddyfile da máquina um bloco para o domínio, apontando para a `WEB_PORT` escolhida. Não substitua o arquivo: os blocos que já estão lá continuam valendo.

```bash
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak
printf '\n%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' '<domínio>' '<WEB_PORT>' | sudo tee -a /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

O Caddy tira o certificado sozinho, desde que as portas 80 e 443 estejam abertas. Com a Cloudflare na frente, veja os comentários de `deploy/vm/Caddyfile`. Esse arquivo é um Caddyfile completo para máquina dedicada só a este projeto; numa máquina com outros sites, use só o bloco acima.

## 3. Publicar (o time)

Pelo GitHub, sem entrar na máquina. Três jeitos de disparar o workflow `.github/workflows/deploy.yml`:

- **Botão:** Actions > Deploy > Run workflow, com o nome da branch ou da tag (padrão: `main`). Pelo terminal: `gh workflow run deploy.yml -f ref=main`.
- **Tag `v*`:** `git tag v1.0 && git push origin v1.0` sobe exatamente aquele commit. Toda tag `v*` enviada ao GitHub publica.
- **A cada push na `main`:** só com a variável do repositório `AUTO_DEPLOY` igual a `true`. Sem ela, merge não muda a demo.

O deploy atualiza o repositório na máquina, reconstrói, sobe e espera `GET /api/health` responder. Se a API não subir, o log aparece na execução do workflow e ela termina com erro. Um deploy por vez: o seguinte espera o anterior terminar.

O site mostra o que subiu por último. Para testar uma branch antes do merge, publique a branch e, depois de conferir, publique a `main` de novo.

Quem administra também pode publicar de dentro da máquina, na pasta `nexxus-transport`, como `deploy`: `bash deploy/vm/deploy.sh` (a `main`), `bash deploy/vm/deploy.sh minha-branch` ou `bash deploy/vm/deploy.sh v1.0`.

## 4. Chave e secrets do GitHub (uma vez, quem administra)

O workflow entra na máquina por SSH com uma chave própria. O usuário `deploy` está no grupo `docker`, que equivale a root na máquina; por isso a chave entra no `authorized_keys` com um comando forçado, `deploy/vm/ci-deploy.sh`, e com `restrict` (sem terminal, sem redirecionamento de portas). O workflow manda só o nome da branch ou da tag; o `ci-deploy.sh` recusa qualquer coisa que não seja um nome e chama o `deploy.sh`.

Gere o par numa máquina sua e autorize a pública com o comando forçado:

```bash
ssh-keygen -t ed25519 -f deploy_key -N "" -C "github-actions-deploy"
# O usuário deploy não tem senha: quem tem sudo na máquina acrescenta a linha.
{ printf 'command="bash /home/deploy/nexxus-transport/deploy/vm/ci-deploy.sh",restrict '; cat deploy_key.pub; } |
  ssh <usuário com sudo>@<IP da máquina> 'sudo install -d -m 700 -o deploy -g deploy /home/deploy/.ssh &&
  sudo tee -a /home/deploy/.ssh/authorized_keys >/dev/null &&
  sudo chown deploy:deploy /home/deploy/.ssh/authorized_keys && sudo chmod 600 /home/deploy/.ssh/authorized_keys'
# A chave pública da própria máquina, para o workflow recusar outra no lugar dela.
ssh-keyscan -t ed25519 <IP da máquina> > known_hosts
```

A linha no `authorized_keys` fica assim:

```
command="bash /home/deploy/nexxus-transport/deploy/vm/ci-deploy.sh",restrict ssh-ed25519 AAAA... github-actions-deploy
```

Confira a impressão digital de `known_hosts` (`ssh-keygen -lf known_hosts`) com a que a máquina mostra (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`, nela). Com o SSH fora da porta 22, rode `ssh-keyscan -p <porta>`: o `known_hosts` sai com `[IP]:porta`.

Para conferir a chave sem publicar nada: `ssh -i deploy_key deploy@<IP da máquina> 'x; id'` deve responder `Recusado: ... não é nome de branch nem de tag.`

Em Settings > Secrets and variables > Actions:

| Tipo | Nome | Valor |
|---|---|---|
| Secret | `DEPLOY_HOST` | IP ou domínio da máquina (o mesmo usado no `ssh-keyscan`) |
| Secret | `DEPLOY_USER` | `deploy` |
| Secret | `DEPLOY_SSH_KEY` | o conteúdo de `deploy_key` (a chave privada) |
| Secret | `DEPLOY_KNOWN_HOSTS` | o conteúdo de `known_hosts` |
| Secret | `DEPLOY_PORT` | só se o SSH não estiver na porta 22 |
| Variable | `AUTO_DEPLOY` | `true` para publicar a cada push na `main`. Sem ela, só o botão e as tags |

Com o `gh`, da pasta do repositório:

```bash
gh secret set DEPLOY_HOST -b "<IP da máquina>"
gh secret set DEPLOY_USER -b deploy
gh secret set DEPLOY_SSH_KEY < deploy_key
gh secret set DEPLOY_KNOWN_HOSTS < known_hosts
```

Apague `deploy_key` da sua máquina depois de cadastrar o secret.

## 5. Conferir

```bash
curl https://<domínio>/api/health
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<domínio>/api/dev/reset
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{"vehicleId":"bus-1","events":[]}' https://<domínio>/api/counts
```

O `/api/health` diz o que está no ar: `{"ok":true,"data":"postgres"}` (`data: "memory"` na máquina da demo quer dizer que os dados somem a cada deploy). A rota `/api/dev/reset` deve responder `401` ou `404`, e `/api/counts` sem token deve responder `401`.

Depois abra o link no celular, pelo 4G: é o teste que pega DNS, certificado e firewall.

Para conferir que o contador alcança a demo pública, envie pessoas inventadas com o `COUNTER_TOKEN` da máquina e veja a contagem aparecer em `#/painel`:

```bash
cd edge
COUNTER_TOKEN=<token> python3 -m counter --source synthetic --api https://<domínio>/api --vehicle bus-1
```

O teste do contador e o reset da seção 6 pedem o `COUNTER_TOKEN`. Peça o valor a quem administra a máquina e não cole o token em issue, pull request ou chat.

## 6. Preparar a gravação da demo

1. Quem administra põe `VEHICLE_CAPACITY=bus-1:4:8` no `.env` da máquina: o Ônibus 1 fica com 4 lugares e capacidade 8, e poucas pessoas passando por uma porta já mudam o nível de lotação. `DEV_ROUTES=1` fica até o fim da gravação. Depois, o time publica pela Action (Actions > Deploy > Run workflow, seção 3) para a mudança valer.
2. Antes de cada tomada, zere as contagens e pare o relógio da simulação. Os ônibus ficam a 3 e a 8 minutos do Terminal até o próximo reset:

   ```bash
   curl -X POST -H "Authorization: Bearer <token>" -H 'Content-Type: application/json' \
     -d '{"freeze": true}' https://<domínio>/api/dev/reset
   ```

   A resposta é `{"counts":0,"clock":"frozen"}`. Sem `{"freeze": true}`, o relógio volta a andar.
3. Depois da gravação, se o reset não for mais necessário, quem administra deixa `DEV_ROUTES=0` e `VEHICLE_CAPACITY=` vazio no `.env`, e o time publica de novo pela Action.

## Voltar atrás

Na pasta `nexxus-transport`, como `deploy`: `docker compose down` (os volumes ficam). Restaure o Caddyfile: `sudo cp /etc/caddy/Caddyfile.bak /etc/caddy/Caddyfile && sudo systemctl reload caddy`. Para cortar o acesso do GitHub, apague a linha da chave em `/home/deploy/.ssh/authorized_keys`.

## Quando algo dá errado

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| `deploy.sh` recusa subir por demo aberta | `COUNTER_TOKEN` vazio ou ausente no `.env` | Defina `COUNTER_TOKEN` no `.env` (e `DEV_ROUTES=0` se o reset não for necessário); em máquina de teste, use `ALLOW_OPEN_DEMO=1` |
| `deploy.sh` para no `git pull` | Alguém editou arquivo dentro da pasta, na máquina | `git status` na máquina; desfaça a mudança. A máquina só recebe o que está no GitHub |
| Página abre, `/api` responde 502 | A API não subiu ou ainda está esperando o banco | `docker compose logs api` |
| `health` mostra `"data":"memory"` | `DATABASE_URL` vazia no `.env`, ou `db` fora de `COMPOSE_PROFILES` | Corrija o `.env` e rode o deploy de novo |
| Mudei o `.env` e nada mudou | As variáveis `VITE_*` entram no build; as outras, quando o container é recriado | Rode o deploy de novo |
| O Docker diz que a porta está em uso | `WEB_PORT` ou `API_PORT` ocupada por outra coisa na máquina | Outras portas no `.env` e a mesma `WEB_PORT` no bloco do Caddyfile |
| Workflow diz `Falta o secret` | Secret não cadastrado | Seção 4 |
| Workflow falha com `Host key verification failed` | `DEPLOY_KNOWN_HOSTS` não bate com a máquina (chave refeita, outro IP, outra porta) | Refaça o `ssh-keyscan` com o mesmo endereço e porta dos secrets e confira a impressão digital |
| Workflow falha com `Permission denied` | Chave errada no secret, ou a pública não está no `authorized_keys` do `deploy` | Refaça a seção 4 |
| Workflow mostra `Recusado: ... não é nome de branch nem de tag` | O nome digitado no botão tem espaço, `..` ou caractere fora de letras, números, `.`, `_`, `-` e `/` | Rode de novo com o nome exato da branch ou da tag |
| Disco cheio depois de muitos deploys | Imagens antigas do Docker | `docker system prune -af` (não apaga volumes) |

## O que fica fora do repositório

Senhas, o `.env` da máquina, quem tem acesso, os registros de DNS e o que fazer se o provedor cair. Quem tem acesso fica anotado em `interno/<evento>/notas.md`; senhas e chaves, num gerenciador de senhas que pelo menos duas pessoas do time alcancem.
