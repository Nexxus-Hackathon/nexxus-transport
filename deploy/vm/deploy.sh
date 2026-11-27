#!/bin/bash
# Deploy na máquina da demo: atualiza o repositório, sobe os serviços de novo e confere o health.
#
# Uso, de dentro da pasta do repositório na máquina (ou pelo workflow .github/workflows/deploy.yml):
#   bash deploy/vm/deploy.sh                  sobe a main
#   bash deploy/vm/deploy.sh minha-branch     sobe uma branch, para testar antes do merge
#
# O site público mostra o que subiu por último: depois de testar uma branch, rode de novo sem argumento.
# Para no primeiro erro. Se alguém editou arquivo dentro da pasta na máquina, o git recusa e nada sobe:
# a máquina da demo só recebe o que está no GitHub.
set -euo pipefail

# Tudo dentro de uma função: o bash lê o script inteiro antes de rodar, então o `git pull` pode trocar este
# arquivo no meio do caminho sem bagunçar a execução.
main() {
  local branch="${1:-main}"
  cd "$(dirname "${BASH_SOURCE[0]}")/../.."

  [ -f .env ] || { echo "Falta o arquivo .env nesta pasta (copie de .env.example)."; exit 1; }

  git fetch --prune origin
  git checkout "$branch"
  git pull --ff-only origin "$branch"
  echo "Subindo: $(git log --oneline -1 | cut -c1-100)"

  docker compose up -d --build --remove-orphans

  # Mesma porta que o docker-compose.yml publica para o front.
  local port
  port="$(grep -E '^WEB_PORT=' .env | tail -1 | cut -d= -f2 | tr -d '[:space:]' || true)"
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
