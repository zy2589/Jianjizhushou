#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ "$(uname -s)" != Darwin ]]; then
  echo 'This workspace requires macOS.' >&2
  exit 2
fi
source "$ROOT/scripts/macos_environment.sh"
if [[ $# -eq 0 ]]; then
  exec "$ROOT/.venv/bin/python"
fi
exec "$@"
