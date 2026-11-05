#!/usr/bin/env bash
# cc-code Plugin - 文档站只读静态服务（零 LLM；只用系统 python3；不是应用服务）
# 用法: bash takeover-serve.sh start|stop|status <project_root>
#   start   起服务（幂等：已在跑直接复用）。stdout 固定两行：PORT=<n> / PID=<n>
#           没有 python3：输出 SERVE=none 并退出 0（调用方改给 file:// 地址）
#   stop    停服务，释放端口。输出 STOPPED=yes|no
#   status  输出 RUNNING=yes|no 以及（在跑时）PORT / PID
# 端口：项目绝对路径 cksum 映射到 7000-7999，被占用则顺延；记在 .cc-code/.runtime/docs-serve.{pid,port}
# 只监听 127.0.0.1，只读目录 <root>/.cc-code/docs-site。
set -euo pipefail

SUB="${1:-}"
ROOT="${2:-$(pwd)}"
ROOT="$(cd "$ROOT" && pwd)"
SITE="$ROOT/.cc-code/docs-site"
RT="$ROOT/.cc-code/.runtime"
PIDF="$RT/docs-serve.pid"
PORTF="$RT/docs-serve.port"

alive() {
  local pid="$1"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && ps -p "$pid" -o command= 2>/dev/null | grep -q 'http.server'
}

port_free() {
  ! (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null
}

base_port() {
  local sum
  sum="$(printf '%s' "$ROOT" | cksum | awk '{print $1}')"
  echo $((7000 + sum % 1000))
}

read_state() {
  PID=""; PORT=""
  if [ -f "$PIDF" ]; then PID="$(cat "$PIDF" 2>/dev/null || true)"; fi
  if [ -f "$PORTF" ]; then PORT="$(cat "$PORTF" 2>/dev/null || true)"; fi
  return 0
}

case "$SUB" in
  start)
    if ! command -v python3 >/dev/null 2>&1; then
      echo "SERVE=none"
      exit 0
    fi
    [ -d "$SITE" ] || { echo "ERROR=docs-site 不存在：$SITE" >&2; exit 1; }
    mkdir -p "$RT"
    read_state
    if alive "$PID" && [ -n "$PORT" ]; then
      echo "PORT=$PORT"
      echo "PID=$PID"
      exit 0
    fi
    rm -f "$PIDF" "$PORTF"
    p="$(base_port)"
    tries=0
    while ! port_free "$p"; do
      p=$((p + 1))
      [ "$p" -gt 7999 ] && p=7000
      tries=$((tries + 1))
      [ "$tries" -ge 1000 ] && { echo "ERROR=7000-7999 端口全部被占用" >&2; exit 1; }
    done
    nohup python3 -m http.server "$p" --bind 127.0.0.1 --directory "$SITE" >"$RT/docs-serve.log" 2>&1 &
    pid=$!
    disown "$pid" 2>/dev/null || true
    i=0
    while [ "$i" -lt 40 ]; do
      if ! kill -0 "$pid" 2>/dev/null; then echo "ERROR=服务启动失败，见 $RT/docs-serve.log" >&2; exit 1; fi
      port_free "$p" || break
      sleep 0.1
      i=$((i + 1))
    done
    echo "$pid" >"$PIDF"
    echo "$p" >"$PORTF"
    echo "PORT=$p"
    echo "PID=$pid"
    ;;
  stop)
    read_state
    if alive "$PID"; then
      kill "$PID" 2>/dev/null || true
      i=0
      while kill -0 "$PID" 2>/dev/null && [ "$i" -lt 30 ]; do sleep 0.1; i=$((i + 1)); done
      kill -9 "$PID" 2>/dev/null || true
      rm -f "$PIDF" "$PORTF"
      echo "STOPPED=yes"
    else
      rm -f "$PIDF" "$PORTF"
      echo "STOPPED=no"
    fi
    ;;
  status)
    read_state
    if alive "$PID" && [ -n "$PORT" ]; then
      echo "RUNNING=yes"
      echo "PORT=$PORT"
      echo "PID=$PID"
    else
      echo "RUNNING=no"
    fi
    ;;
  *)
    echo "用法: takeover-serve.sh start|stop|status <project_root>" >&2
    exit 2
    ;;
esac
