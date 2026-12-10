#!/usr/bin/env bash
set -uo pipefail
P="${PAR:-4}"
BENCH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bash "$BENCH/env-baseline.sh"
printf '%s\n' "$@" | xargs -P "$P" -I{} bash -c 'set -- $(echo {} | tr "#" " "); bash "'"$BENCH"'/run.sh" "$1" "$2" "${3:-}" 2>&1 | tail -1'
echo "=== done $(date +%H:%M:%S)"
