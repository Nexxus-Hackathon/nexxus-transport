# Ambiente público

Como pôr a aplicação num endereço público, para a demo e a submissão.

O desenho: uma máquina Linux roda `docker compose up -d --build` com o `docker-compose.yml` da raiz. O Caddy fica na frente, cuida do HTTPS e repassa para o front (`127.0.0.1:8080`). O nginx do front serve a página e repassa `/api` para a API. O banco, se ligado, só é alcançado pela API.

```
visitante ──HTTPS──▶ Caddy ──▶ web (nginx, :8080) ──/api──▶ api ──▶ db
```

## 1. Preparar a máquina (uma vez)

Uma máquina pequena com Ubuntu basta (1 vCPU e 2 GB de memória; o build do front é a parte que mais pede memória).

```bash
# Docker (script oficial) e Caddy
curl -fsSL https://get.docker.com | sudo sh
sudo apt-get install -y caddy

# Um usuário só para o deploy, que pode usar o Docker
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy
```

No firewall do provedor, abra só as portas 22, 80 e 443.

Como o usuário `deploy`:

```bash
git clone https://github.com/Nexxus-Hackathon/nexxus-transport.git app
cd app
cp .env.example .env
nano .env
bash deploy/vm/deploy.sh
```

Na máquina pública, defina no `.env` antes de rodar o `deploy.sh` (o script recusa subir uma demo aberta, salvo com `ALLOW_OPEN_DEMO=1` em máquina de teste):

- `COUNTER_TOKEN` com um valor aleatório (por exemplo, `openssl rand -hex 24`);
- `DEV_ROUTES=0` (ou mantenha `1` usando o mesmo `COUNTER_TOKEN` para proteger o reset);
- `WEB_BIND=127.0.0.1` (para o front escutar só atrás do Caddy);
- banco ligado (`COMPOSE_PROFILES=db` e `DATABASE_URL`) com `POSTGRES_PASSWORD` própria para os dados não sumirem a cada deploy.

Repositório privado: crie uma chave de deploy só de leitura (Settings > Deploy keys) e clone por SSH.

## 2. Domínio e HTTPS

1. Aponte o registro A do domínio para o IP da máquina.
2. Em máquina só deste projeto, edite `deploy/vm/Caddyfile` com o domínio, copie para `/etc/caddy/Caddyfile` e rode `sudo systemctl reload caddy`. Em máquina que já hospeda outros sites, veja a seção específica abaixo.

O Caddy tira o certificado sozinho. Sem domínio ainda, a aplicação responde por HTTP no IP da máquina. Com a Cloudflare na frente, veja os comentários do Caddyfile.

## 3. Publicar

Da máquina, na pasta `app`:

```bash
bash deploy/vm/deploy.sh                 # sobe a main
bash deploy/vm/deploy.sh minha-branch    # sobe uma branch, para testar antes do merge
```

O script atualiza o repositório, reconstrói, sobe e espera `GET /api/health` responder. Se a API não subir, mostra o log e termina com erro. O site mostra o que subiu por último: depois de testar uma branch, rode de novo sem argumento.

## 4. Publicar pelo GitHub (opcional)

O workflow `.github/workflows/deploy.yml` entra na máquina por SSH e roda o mesmo script.

Gere um par de chaves só para isso e autorize a pública na máquina:

```bash
ssh-keygen -t ed25519 -f deploy_key -N "" -C "github-actions-deploy"
ssh-copy-id -i deploy_key.pub deploy@<IP da máquina>
```

Em Settings > Secrets and variables > Actions:

| Tipo | Nome | Valor |
|---|---|---|
| Secret | `DEPLOY_HOST` | IP ou domínio da máquina |
| Secret | `DEPLOY_USER` | `deploy` |
| Secret | `DEPLOY_SSH_KEY` | o conteúdo de `deploy_key` (a chave privada) |
| Secret | `DEPLOY_PORT` | só se o SSH não estiver na porta 22 |
| Variable | `DEPLOY_DIR` | pasta do repositório na máquina, a partir da pasta do usuário. Padrão: `app` |
| Variable | `AUTO_DEPLOY` | `true` para publicar a cada push na `main`. Sem ela, só manual |

Apague o arquivo `deploy_key` da sua máquina depois de colar no GitHub.

Uso manual: Actions > Deploy > Run workflow, escolhendo a branch.

## 5. Conferir

```bash
curl https://<domínio>/api/health
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<domínio>/api/dev/reset
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{"vehicleId":"bus-1","events":[]}' https://<domínio>/api/counts
```

O `/api/health` diz o que está no ar: `{"ok":true,"data":"postgres"}` (`data: "memory"` na máquina da demo quer dizer que os dados somem a cada deploy). A rota `/api/dev/reset` deve responder `401` ou `404`, e `/api/counts` sem token deve responder `401`.

Depois abra o link no celular, pelo 4G: é o teste que pega DNS, certificado e firewall.

Para conferir que o contador alcança a demo pública, envie pessoas inventadas com o mesmo token do `.env` da máquina e veja a contagem aparecer em `#/painel`:

```bash
cd edge
COUNTER_TOKEN=<valor do .env> python3 -m counter --source synthetic --api https://<domínio>/api --vehicle bus-1
```

## 6. Preparar a gravação da demo

1. No `.env` da máquina, `VEHICLE_CAPACITY=bus-1:4:8`: o Ônibus 1 fica com 4 lugares e capacidade 8, e poucas pessoas passando por uma porta já mudam o nível de lotação. Mantenha `DEV_ROUTES=1` até o fim da gravação. Rode `bash deploy/vm/deploy.sh` para valer.
2. Antes de cada tomada, zere as contagens e pare o relógio da simulação. Os ônibus ficam a 3 e a 8 minutos do Terminal até o próximo reset:

   ```bash
   curl -X POST -H "Authorization: Bearer <COUNTER_TOKEN>" -H 'Content-Type: application/json' \
     -d '{"freeze": true}' https://<domínio>/api/dev/reset
   ```

   A resposta é `{"counts":0,"clock":"frozen"}`. Sem `{"freeze": true}`, o relógio volta a andar.
3. Depois da gravação, se o reset não for mais necessário: `DEV_ROUTES=0` e `VEHICLE_CAPACITY=` vazio no `.env`, e `bash deploy/vm/deploy.sh` de novo.

## Máquina que já hospeda outras aplicações

- Clone o repositório em uma pasta com nome próprio (por exemplo, `nexxus-transport`). Se o deploy for pelo GitHub, ponha o mesmo nome na variável `DEPLOY_DIR`.
- No `.env`, escolha portas livres para `WEB_PORT` e `API_PORT` e defina `WEB_BIND=127.0.0.1`. O nome do projeto do Compose já é fixo (`nexxus-transport` no `docker-compose.yml`), para não dividir contêineres nem volumes com outras aplicações.
- Antes de editar `/etc/caddy/Caddyfile`, faça uma cópia (`sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak`). Acrescente ao arquivo existente só o bloco do domínio apontando para `127.0.0.1:<WEB_PORT>`, sem sobrescrever o arquivo e sem incluir o bloco `:80`.
- Valide a configuração com `sudo caddy validate --config /etc/caddy/Caddyfile` antes de rodar `sudo systemctl reload caddy`.
- Para voltar atrás: rode `docker compose down` na pasta do projeto e restaure a cópia do Caddyfile (`sudo cp /etc/caddy/Caddyfile.bak /etc/caddy/Caddyfile && sudo systemctl reload caddy`).

## Quando algo dá errado

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| `deploy.sh` recusa subir por demo aberta | `COUNTER_TOKEN` vazio ou ausente no `.env` | Defina `COUNTER_TOKEN` no `.env` (e `DEV_ROUTES=0` se o reset não for necessário); em máquina de teste, use `ALLOW_OPEN_DEMO=1` |
| `deploy.sh` para no `git pull` | Alguém editou arquivo dentro da pasta, na máquina | `git status` na máquina; desfaça a mudança. A máquina só recebe o que está no GitHub |
| Página abre, `/api` responde 502 | A API não subiu ou ainda está esperando o banco | `docker compose logs api` |
| `health` mostra `"data":"memory"` | `DATABASE_URL` vazia no `.env`, ou `db` fora de `COMPOSE_PROFILES` | Corrija o `.env` e rode o deploy de novo |
| Mudei o `.env` e nada mudou | As variáveis `VITE_*` entram no build; as outras, quando o container é recriado | `docker compose up -d --build` |
| O Docker diz que a porta está em uso | Outra coisa na 8080 ou na 3000 | `WEB_PORT` e `API_PORT` no `.env` (e a porta no Caddyfile) |
| Workflow falha com `Permission denied` | Chave errada no secret, ou a pública não está na máquina | Refaça o passo 4 |
| Disco cheio depois de muitos deploys | Imagens antigas do Docker | `docker system prune -af` (não apaga volumes) |

## O que fica fora do repositório

Senhas, o `.env` da máquina, quem tem acesso, os registros de DNS e o que fazer se o provedor cair. Quem tem acesso fica anotado em `interno/<evento>/notas.md`; senhas e chaves, num gerenciador de senhas que pelo menos duas pessoas do time alcancem.
