#!/usr/bin/env bash
# Hot-reload PR Flow in Docker (same .env / ./data as production compose).
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

# shellcheck source=scripts/ensure-docker-access.sh
source "$root/scripts/ensure-docker-access.sh"
ensure_docker_access "$0" "$@"

# bash treats UID as readonly; use DOCKER_* for compose interpolation.
export DOCKER_UID="$(id -u)"
export DOCKER_GID="$(id -g)"
export PR_FLOW_AGENT_HOME="${PR_FLOW_AGENT_HOME:-$HOME}"

"$root/scripts/prepare-ai-agents.sh" >/dev/null

if [[ $# -eq 0 ]]; then
  set -- up --build
fi

exec docker compose -f docker-compose.dev.yml -f docker-compose.agents.yml "$@"
