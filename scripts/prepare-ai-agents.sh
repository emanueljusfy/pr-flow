#!/usr/bin/env bash
# Resolve host agent CLIs into wrappers the Docker app can exec.
# Cursor's installer uses the names `agent` and `cursor-agent`; another tool may
# occupy those names on the host PATH. Wrappers always point at the real CLI.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
home="${PR_FLOW_AGENT_HOME:-${HOME:-}}"
bin_dir="${PR_FLOW_AGENT_BIN:-$root/data/ai-agents/bin}"

if [[ -z "$home" ]]; then
  echo "prepare-ai-agents: HOME is empty" >&2
  exit 1
fi

mkdir -p "$bin_dir" \
  "$home/.claude" \
  "$home/.local/share/claude" \
  "$home/.local/state/claude" \
  "$home/.cursor" \
  "$home/.config/cursor" \
  "$home/.local/share/cursor-agent"

if [[ ! -f "$home/.claude.json" ]]; then
  printf '{}\n' >"$home/.claude.json"
  chmod 600 "$home/.claude.json" 2>/dev/null || true
fi

is_grok_cli() {
  local bin="$1"
  local help=""
  help="$("$bin" --help 2>/dev/null || true)"
  [[ "$help" == *"Grok Build"* || "$help" == *"Usage: grok"* ]]
}

is_cursor_cli() {
  local bin="$1"
  [[ -x "$bin" ]] || return 1
  is_grok_cli "$bin" && return 1
  local version=""
  version="$("$bin" --version 2>/dev/null || true)"
  [[ "$version" =~ ^[0-9]{4}\.[0-9]{2}\.[0-9]{2} ]]
}

resolve_claude() {
  local candidate=""
  if candidate="$(command -v claude 2>/dev/null)" && [[ -n "$candidate" ]]; then
    printf '%s\n' "$candidate"
    return 0
  fi
  if [[ -x "$home/.local/bin/claude" ]]; then
    printf '%s\n' "$home/.local/bin/claude"
    return 0
  fi
  return 1
}

resolve_cursor() {
  local candidate="" version_dir="" latest=""

  if candidate="$(command -v cursor-agent 2>/dev/null)" && is_cursor_cli "$candidate"; then
    printf '%s\n' "$candidate"
    return 0
  fi
  if candidate="$(command -v agent 2>/dev/null)" && is_cursor_cli "$candidate"; then
    printf '%s\n' "$candidate"
    return 0
  fi

  if [[ -d "$home/.local/share/cursor-agent/versions" ]]; then
    latest="$(find "$home/.local/share/cursor-agent/versions" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null | sort -V | tail -n 1)"
    if [[ -n "$latest" ]]; then
      version_dir="$home/.local/share/cursor-agent/versions/$latest/cursor-agent"
      if is_cursor_cli "$version_dir"; then
        printf '%s\n' "$version_dir"
        return 0
      fi
    fi
  fi
  return 1
}

resolve_kiro() {
  local candidate=""
  if candidate="$(command -v kiro-cli 2>/dev/null)" && [[ -n "$candidate" ]]; then
    printf '%s\n' "$candidate"
    return 0
  fi
  return 1
}

write_wrapper() {
  local name="$1"
  local target="$2"
  local resolved=""
  local wrapper="$bin_dir/$name"
  resolved="$(readlink -f "$target" 2>/dev/null || printf '%s\n' "$target")"
  cat >"$wrapper" <<EOF
#!/bin/sh
exec $(printf '%q' "$resolved") "\$@"
EOF
  chmod 755 "$wrapper"
}

rm -f "$bin_dir/claude" "$bin_dir/agent" "$bin_dir/cursor-agent" "$bin_dir/kiro-cli"

if claude_bin="$(resolve_claude)"; then
  write_wrapper claude "$claude_bin"
  echo "claude -> $claude_bin"
else
  echo "claude: not found"
fi

if cursor_bin="$(resolve_cursor)"; then
  write_wrapper agent "$cursor_bin"
  write_wrapper cursor-agent "$cursor_bin"
  echo "cursor-agent -> $cursor_bin"
else
  echo "cursor-agent: not found"
fi

if kiro_bin="$(resolve_kiro)"; then
  write_wrapper kiro-cli "$kiro_bin"
  echo "kiro-cli -> $kiro_bin"
else
  echo "kiro-cli: not found"
fi
