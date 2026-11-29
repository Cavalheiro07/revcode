#!/usr/bin/env bash
# Sobe o RevCode inteiro (banco, API, frontend e IAs) na sua máquina.
#
#   ./revcode.sh            sobe tudo (primeira vez: baixa imagens e ~5 GB de modelos)
#   ./revcode.sh --teste    sobe sem os modelos de IA (desafios prontos; pouca RAM)
#   ./revcode.sh down       para tudo (os dados ficam)
#   ./revcode.sh reset      para tudo e APAGA banco e modelos baixados
#   ./revcode.sh logs [svc] acompanha os logs (ex.: ./revcode.sh logs ia)
set -euo pipefail
cd "$(dirname "$0")"
COMPOSE=(docker compose -f docker-compose.local.yml)

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker não encontrado. Instale o Docker Desktop (https://www.docker.com/products/docker-desktop/) ou, no Mac: brew install --cask docker" >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "O Docker está instalado, mas não está rodando. Abra o Docker Desktop e tente de novo." >&2
  exit 1
fi

case "${1:-up}" in
  down)  "${COMPOSE[@]}" down; exit ;;
  reset) "${COMPOSE[@]}" down -v; exit ;;
  logs)  shift; "${COMPOSE[@]}" logs -f "$@"; exit ;;
  --teste) export IA_MODO=teste ;;
  up) ;;
  *) sed -n '2,9p' "$0"; exit 1 ;;
esac

"${COMPOSE[@]}" up --build -d

cat <<MSG

Pronto (o frontend leva uns segundos para instalar as dependências na primeira vez):

  Frontend   http://localhost:5173   (admin@revcode.dev / admin12345  ou  demo@revcode.dev / demo12345)
  API        http://localhost:3333/api/health
  Swagger    http://localhost:3333/api/docs

As IAs: ${IA_MODO:-modelos} -> acompanhe com  ./revcode.sh logs ia   (pronto quando aparecer "RevCode API 1.0")
Parar: ./revcode.sh down
MSG
