#!/usr/bin/env bash
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DIR/../../../.." && pwd)"
LIST="$DIR/covers.list"
cd "$ROOT" || exit 2
[ -f "$LIST" ] || { echo "TOTAL=0 FAILED=0"; exit 0; }

run_one() {
  case "$1" in
    *.mjs|*.js|*.cjs) node "$1" ;;
    *.ts) npx --no-install tsx "$1" ;;
    *.py) python3 "$1" ;;
    *.sh) bash "$1" ;;
    *) echo "不认识的脚本类型：$1"; return 2 ;;
  esac
}

TOTAL=0
FAILED=0
while IFS="$(printf '\t')" read -r ID FP SCRIPT; do
  [ -n "${ID:-}" ] || continue
  TOTAL=$((TOTAL + 1))
  if [ ! -f "$SCRIPT" ]; then
    FAILED=$((FAILED + 1))
    echo "FAIL $ID 脚本不存在：$SCRIPT"
    continue
  fi
  if OUT="$(run_one "$SCRIPT" 2>&1)"; then
    continue
  fi
  if OUT2="$(run_one "$SCRIPT" 2>&1)"; then
    echo "FLAKY $ID 第一次失败、重试通过：$(printf '%s' "$OUT" | tail -n 1)"
    continue
  fi
  FAILED=$((FAILED + 1))
  echo "FAIL $ID $(printf '%s' "$OUT2" | tail -n 1)"
done < "$LIST"

echo "TOTAL=$TOTAL FAILED=$FAILED"
[ "$FAILED" -eq 0 ]
