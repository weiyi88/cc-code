#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
for test_file in tests/*.test.mjs; do
  [ -f "$test_file" ] || continue
  echo "=== $test_file"
  node "$test_file"
done
bash scripts/verify-codex.sh
