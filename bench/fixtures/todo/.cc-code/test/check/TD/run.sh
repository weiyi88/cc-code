#!/usr/bin/env bash
set -u
set -m
export PLAYWRIGHT_SKIP_BROWSER_GC=1
DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DIR/../../../.." && pwd)"
LIST="$DIR/covers.list"
cd "$ROOT" || exit 2
[ -f "$LIST" ] || { echo "TOTAL=0 FAILED=0"; exit 0; }

LIMIT="${CC_CHECK_TIMEOUT:-60}"
case "$LIMIT" in
  ''|*[!0-9]*|0) LIMIT=60 ;;
esac

WORK="$(mktemp -d "${TMPDIR:-/tmp}/cc-check.XXXXXX")" || exit 2
trap 'rm -rf "$WORK"' EXIT

run_one() {
  case "$1" in
    *.mjs|*.js|*.cjs) node "$1" ;;
    *.ts) npx --no-install tsx "$1" ;;
    *.py) python3 "$1" ;;
    *.sh) bash "$1" ;;
    *) echo "不认识的脚本类型：$1"; return 2 ;;
  esac
}

run_limited() {
  local out="$WORK/out" mark="$WORK/timeout" pid wd rc
  rm -f "$out" "$mark"
  run_one "$1" < /dev/null > "$out" 2>&1 &
  pid=$!
  ( sleep "$LIMIT"; : > "$mark"; kill -TERM -"$pid"; sleep 2; kill -KILL -"$pid" ) > /dev/null 2>&1 &
  wd=$!
  wait "$pid"
  rc=$?
  kill -TERM -"$wd" 2> /dev/null
  wait "$wd" 2> /dev/null
  if [ -f "$mark" ]; then
    RESULT="超时（>${LIMIT} 秒）"
    return 124
  fi
  RESULT="$(tail -n 1 "$out" 2> /dev/null)"
  return "$rc"
}

TOTAL=0
FAILED=0
RESULT=""
while IFS="$(printf '\t')" read -r ID FP SCRIPT; do
  [ -n "${ID:-}" ] || continue
  TOTAL=$((TOTAL + 1))
  if [ ! -f "$SCRIPT" ]; then
    FAILED=$((FAILED + 1))
    echo "FAIL $ID 脚本不存在：$SCRIPT"
    continue
  fi
  if run_limited "$SCRIPT" 2> /dev/null; then
    continue
  fi
  FIRST="$RESULT"
  if run_limited "$SCRIPT" 2> /dev/null; then
    echo "FLAKY $ID 第一次失败、重试通过：$FIRST"
    continue
  fi
  FAILED=$((FAILED + 1))
  echo "FAIL $ID $RESULT"
done < "$LIST"

echo "TOTAL=$TOTAL FAILED=$FAILED"
[ "$FAILED" -eq 0 ]
