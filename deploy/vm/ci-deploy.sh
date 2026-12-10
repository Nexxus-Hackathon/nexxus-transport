#!/bin/bash
# Comando forçado da chave do GitHub Actions na máquina da demo: com ela, só dá para rodar o deploy.
#
# O usuário deploy está no grupo docker, que equivale a root na máquina. Por isso a chave do workflow
# .github/workflows/deploy.yml entra no authorized_keys dele presa a este script (ver docs/DEPLOY.md, seção 4):
#   command="bash /home/deploy/nexxus-transport/deploy/vm/ci-deploy.sh",restrict ssh-ed25519 AAAA... github-actions-deploy
# O workflow manda como comando SSH só o nome da branch ou da tag; o SSH entrega esse texto aqui em
# SSH_ORIGINAL_COMMAND, e qualquer coisa que não seja um nome é recusada antes de chegar ao deploy.sh.
set -euo pipefail

main() {
  local ref="${SSH_ORIGINAL_COMMAND:-}"
  # Letras, números, ponto, hífen, sublinhado e barra; começa por letra ou número e não tem "..".
  if [[ ! "$ref" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$ || "$ref" == *..* ]]; then
    printf 'Recusado: %q não é nome de branch nem de tag.\n' "$ref" >&2
    exit 2
  fi
  exec bash "$(dirname "${BASH_SOURCE[0]}")/deploy.sh" "$ref"
}

main "$@"
