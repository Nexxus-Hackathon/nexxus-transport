# Ambiente público

Como pôr a aplicação num endereço público, para a demo e a submissão. Faça isso antes do evento com o template puro: no hackathon, publicar vira um comando.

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
git clone https://github.com/[PREENCHER: dono]/[PREENCHER: repositório].git app
cd app
cp .env.example .env
nano .env        # chaves, o banco ligado ou não, e uma senha de banco que não seja a padrão
bash deploy/vm/deploy.sh
```

Repositório privado: crie uma chave de deploy só de leitura (Settings > Deploy keys) e clone por SSH.

## 2. Domínio e HTTPS

1. Aponte o registro A do domínio para o IP da máquina.
2. Edite `deploy/vm/Caddyfile` com o domínio, copie para `/etc/caddy/Caddyfile` e rode `sudo systemctl reload caddy`.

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
ssh-copy-id -i deploy_key.pub deploy@[PREENCHER: IP da máquina]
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
curl https://[PREENCHER: domínio]/api/health
```

A resposta diz o que está no ar: `{"ok":true,"data":"postgres"}`. `data: "memory"` na máquina da demo quer dizer que os dados somem a cada deploy.

Depois abra o link no celular, pelo 4G: é o teste que pega DNS, certificado e firewall.

## Quando algo dá errado

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| `deploy.sh` para no `git pull` | Alguém editou arquivo dentro da pasta, na máquina | `git status` na máquina; desfaça a mudança. A máquina só recebe o que está no GitHub |
| Página abre, `/api` responde 502 | A API não subiu ou ainda está esperando o banco | `docker compose logs api` |
| `health` mostra `"data":"memory"` | `DATABASE_URL` vazia no `.env`, ou `db` fora de `COMPOSE_PROFILES` | Corrija o `.env` e rode o deploy de novo |
| Mudei o `.env` e nada mudou | As variáveis `VITE_*` entram no build; as outras, quando o container é recriado | `docker compose up -d --build` |
| O Docker diz que a porta está em uso | Outra coisa na 8080 ou na 3000 | `WEB_PORT` e `API_PORT` no `.env` (e a porta no Caddyfile) |
| Workflow falha com `Permission denied` | Chave errada no secret, ou a pública não está na máquina | Refaça o passo 4 |
| Disco cheio depois de muitos deploys | Imagens antigas do Docker | `docker system prune -af` (não apaga volumes) |

## O que fica fora do repositório

Senhas, o `.env` da máquina, quem tem acesso, os registros de DNS e o que fazer se o provedor cair. Quem tem acesso fica anotado em `interno/<evento>/notas.md`; senhas e chaves, num gerenciador de senhas que pelo menos duas pessoas do time alcancem.
