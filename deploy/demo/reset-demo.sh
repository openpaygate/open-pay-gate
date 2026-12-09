#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${SCRIPT_DIR}"

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.tunnel.yml}"
if [ ! -f "${COMPOSE_FILE}" ]; then
  COMPOSE_FILE="docker-compose.yml"
fi

echo "[$(date -Is)] Resetting OpenPayGate Live Demo (${COMPOSE_FILE})..."
docker compose -f "${COMPOSE_FILE}" pull -q || true
docker compose -f "${COMPOSE_FILE}" stop openpaygate faucet anvil
docker compose -f "${COMPOSE_FILE}" rm -f openpaygate faucet anvil anvil-init
docker volume rm -f openpaygate-demo_demo_data || true

docker compose -f "${COMPOSE_FILE}" up -d anvil
docker compose -f "${COMPOSE_FILE}" up --wait anvil-init
docker compose -f "${COMPOSE_FILE}" up -d faucet openpaygate

echo "[$(date -Is)] Live Demo reset complete."
