#!/usr/bin/env bash
# Re-exec the caller with the docker group when the login session is stale.
# Usage: source this file, then `ensure_docker_access "$0" "$@"`.

ensure_docker_access() {
  local script="$1"
  shift

  if docker info >/dev/null 2>&1; then
    return 0
  fi

  local output=""
  output="$(docker info 2>&1 || true)"

  if [[ "$output" != *"permission denied"* && "$output" != *"Permission denied"* ]]; then
    printf '%s\n' "$output" >&2
    return 1
  fi

  if [[ "${PR_FLOW_DOCKER_SG:-}" == "1" ]]; then
    printf '%s\n' "$output" >&2
    echo "Sem acesso ao socket do Docker mesmo com o grupo docker ativo." >&2
    return 1
  fi

  local user="${USER:-}"
  if [[ -z "$user" ]]; then
    user="$(id -un)"
  fi

  if command -v sg >/dev/null 2>&1 && getent group docker 2>/dev/null | grep -Eq "(^docker:[^:]*:[^:]*:|,)${user}(,|$)"; then
    echo "Sessão sem o grupo docker; ativando o grupo só para este comando." >&2
    local cmd="export PR_FLOW_DOCKER_SG=1; exec $(printf '%q' "$script")"
    local arg
    for arg in "$@"; do
      cmd+=" $(printf '%q' "$arg")"
    done
    exec sg docker -c "$cmd"
  fi

  printf '%s\n' "$output" >&2
  echo "Sem acesso ao socket do Docker. Saia e entre de novo na sessão, ou rode: newgrp docker" >&2
  return 1
}
