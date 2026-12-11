#!/bin/bash
# Deploy na máquina da demo: atualiza o repositório, sobe os serviços de novo e confere o health.
#
# Uso, de dentro da pasta do repositório na máquina (ou pelo workflow .github/workflows/deploy.yml, que chega
# aqui por deploy/vm/ci-deploy.sh):
#   bash deploy/vm/deploy.sh                  sobe a main
#   bash deploy/vm/deploy.sh minha-branch     sobe uma branch, para testar antes do merge
#   bash deploy/vm/deploy.sh v1.0             sobe uma versão marcada (tag), exatamente aquele commit
#
# O site público mostra o que subiu por último: depois de testar uma branch, rode de novo sem argumento.
# Para no primeiro erro. Se alguém editou arquivo dentro da pasta na máquina, o git recusa e nada sobe:
# a máquina da demo só recebe o que está no GitHub.
set -euo pipefail

# Devolve o último valor não comentado de NOME no .env (remove espaços nas pontas e aspas simples ou duplas).
env_value() {
  local name="$1"
  local file="${2:-.env}"
  local line raw value=""

  [ -f "$file" ] || return 0

  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    if [[ "$line" =~ ^[[:space:]]*(#|$) ]]; then
      continue
    fi

    if [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?${name}[[:space:]]*=(.*)$ ]]; then
      raw="${BASH_REMATCH[2]}"
      raw="${raw#"${raw%%[![:space:]]*}"}"
      raw="${raw%"${raw##*[![:space:]]}"}"

      if [[ "$raw" =~ ^\"([^\"]*)\"([[:space:]]*(#.*)?)?$ ]]; then
        value="${BASH_REMATCH[1]}"
      elif [[ "$raw" =~ ^\'([^\']*)\'([[:space:]]*(#.*)?)?$ ]]; then
        value="${BASH_REMATCH[1]}"
      elif [[ "$raw" == \#* ]]; then
        value=""
      else
        raw="${raw%%[[:space:]]#*}"
        value="${raw%"${raw##*[![:space:]]}"}"
      fi
    fi
  done < "$file"

  printf '%s' "$value"
}

# Tudo dentro de uma função: o bash lê o script inteiro antes de rodar, então o `git pull` pode trocar este
# arquivo no meio do caminho sem bagunçar a execução.
main() {
  local ref="${1:-main}"
  cd "$(dirname "${BASH_SOURCE[0]}")/../.."

  [ -f .env ] || { echo "Falta o arquivo .env nesta pasta (copie de .env.example)."; exit 1; }

  local counter_token dev_routes
  counter_token="$(env_value COUNTER_TOKEN)"
  dev_routes="$(env_value DEV_ROUTES)"

  # Recusa subir uma demo aberta antes de mexer no git ou subir contêineres: sem COUNTER_TOKEN, qualquer
  # visitante envia contagens (e com DEV_ROUTES diferente de 0 também zera tudo). Não chama /api/dev/reset
  # para conferir porque a rota apaga as contagens.
  if [ -z "$counter_token" ] && [ "${ALLOW_OPEN_DEMO:-0}" != "1" ]; then
    echo "========================================================================" >&2
    echo "ERRO: demo aberta. COUNTER_TOKEN está vazio ou ausente no .env." >&2
    if [ "${dev_routes:-1}" != "0" ]; then
      echo "Sem COUNTER_TOKEN e com DEV_ROUTES=${dev_routes:-1}, qualquer visitante envia contagens e zera a demo." >&2
    else
      echo "Sem COUNTER_TOKEN, qualquer visitante pode enviar contagens." >&2
    fi
    echo "Defina COUNTER_TOKEN no .env (ex.: openssl rand -hex 24) e, se a rota de" >&2
    echo "reset não for necessária, defina também DEV_ROUTES=0." >&2
    echo "Para liberar em máquina de teste, rode com ALLOW_OPEN_DEMO=1." >&2
    echo "========================================================================" >&2
    exit 1
  fi

  # --force: uma tag refeita no GitHub substitui a antiga daqui.
  git fetch --prune --tags --force origin
  if git show-ref --verify --quiet "refs/tags/$ref"; then
    git checkout --detach "refs/tags/$ref"
  else
    git checkout "$ref"
    git pull --ff-only origin "$ref"
  fi
  echo "Subindo: $(git log --oneline -1 | cut -c1-100)"

  docker compose up -d --build --remove-orphans

  # Mesma porta que o docker-compose.yml publica para o front.
  local port
  port="$(env_value WEB_PORT)"
  local url="http://127.0.0.1:${port:-8080}/api/health"

  # A API leva alguns segundos para subir (e mais um pouco se estiver esperando o banco).
  for attempt in $(seq 1 30); do
    if health="$(curl --fail --silent --max-time 5 "$url")"; then
      echo "No ar: $health"
      docker image prune -f >/dev/null
      return 0
    fi
    sleep 2
  done

  echo "A API não respondeu em $url. Últimas linhas do log:"
  docker compose logs --tail=80
  exit 1
}

main "$@"
