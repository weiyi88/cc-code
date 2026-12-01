#!/usr/bin/env bash
set -uo pipefail
N="${1:-1}"
shift || true
IDS="${*:-S1 S2 S3 S4 S5 S6 S7}"
BENCH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bash "$BENCH/env-baseline.sh"
for ID in $IDS; do
  echo "=== $ID#$N $(date +%H:%M:%S)"
  bash "$BENCH/run.sh" "$ID" "$N" 2>&1 | tail -2
done
echo "=== done $(date +%H:%M:%S)"
