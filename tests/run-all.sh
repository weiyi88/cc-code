#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
for f in scripts/*.sh tests/run-all.sh templates/run.sh; do bash -n "$f"; done
for f in scripts/*.mjs hooks/*.mjs; do node --check "$f"; done
node --test tests/*.test.mjs
