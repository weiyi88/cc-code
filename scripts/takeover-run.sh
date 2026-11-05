#!/usr/bin/env bash
# cc-code Plugin - 接管取证并发编排（零 LLM）
# 用法:
#   bash takeover-run.sh facts  <project_root>      取证 → 合并 → 把事实写进 active/（init 的写者派发之前）
#   bash takeover-run.sh finish <project_root>      复核 → 建文档站 → 起静态服务 → 出结果表（写者交回之后）
#   bash takeover-run.sh refresh <project_root>     check-fix 符合后：只重跑静态取证 + 合并 + 事实区块 + 文档站（不启动项目）
#
# 并发：后端运行时取证与前端取证两路同时跑；总预算默认 300 秒，超出的部分降级并写进 meta.degraded，已完成的照样落盘。
# 环境变量：TAKEOVER_BUDGET（秒，默认 300）  TAKEOVER_ALLOW_START=0|1（0=不允许启动项目，只做静态；默认 1）
#           TAKEOVER_NO_UX=1（跳过前端取证）
# 退出码: 0 完成 / 2 缺 node（只出文件清单） / 4 非项目根
set -uo pipefail

MODE="${1:-}"
ROOT="$(cd "${2:-$(pwd)}" && pwd)"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="$ROOT/.cc-code/.takeover"
BUDGET="${TAKEOVER_BUDGET:-300}"
mkdir -p "$OUT"

ts() { python3 -c 'import time;print(int(time.time()))' 2>/dev/null || date +%s; }
log() { echo "[takeover] $*"; }

# 超时子进程：bash 3.2 与 macOS 都没有 timeout。
# 不用「看门狗后台进程」：它会继承 stdout 管道，脚本执行完管道也不关，外层要等到看门狗自然醒来（实测拖 260s）。
# 改为轮询：前台循环每 0.5s 查一次目标进程是否还活着，到点先 TERM 后 KILL，再顺带清掉它可能带起的整个进程组。
run_limited() {  # run_limited <秒> <日志文件> <命令...>
  local secs="$1" logf="$2"; shift 2
  "$@" >"$logf" 2>&1 &
  local pid=$! waited=0
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$waited" -ge "$secs" ]; then
      kill -TERM "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null
      sleep 2
      kill -KILL "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null
      break
    fi
    sleep 1; waited=$((waited + 1))
  done
  wait "$pid" 2>/dev/null
  return $?
}

if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -lt 18 ]; then
  log "node 不可用（需要 18 以上）：只能产出文件清单，接口 / 页面 / 数据表 / 文档站全部跳过"
  echo "TAKEOVER=degraded reason=no-node"
  exit 2
fi

case "$MODE" in
  facts)
    T0="$(ts)"
    ENVOUT="$(bash "$HERE/takeover-env.sh" "$ROOT" 2>/dev/null || true)"
    echo "$ENVOUT" > "$OUT/env.txt"
    BROWSER="$(echo "$ENVOUT" | sed -n 's/^BROWSER=//p')"

    log "① 文件分桶 + 恒等式自检"
    node "$HERE/takeover-buckets.mjs" "$ROOT" "$OUT" || { log "⛔ 恒等式不成立（脚本缺陷），中止"; exit 3; }

    log "② 静态取证（接口 / 页面 / 数据表 / 设计变量 / 环境变量 / 命令 / 依赖）"
    node "$HERE/takeover-static.mjs" "$ROOT" "$OUT"

    log "③ 依赖图与模块聚类"
    node "$HERE/takeover-graph.mjs" "$ROOT" "$OUT"

    if [ "${TAKEOVER_ALLOW_START:-1}" = "1" ]; then
      log "④ 后端运行时 ‖ 前端运行时（并发）"
      run_limited 120 "$OUT/runtime.log" node "$HERE/takeover-runtime.mjs" "$ROOT" "$OUT" 90 &
      P_RT=$!
      P_UX=""
      if [ "${TAKEOVER_NO_UX:-0}" != "1" ] && [ -n "$BROWSER" ] && [ -f "$HERE/takeover-ux.mjs" ]; then
        REMAIN=$(( BUDGET - ($(ts) - T0) - 40 ))
        [ "$REMAIN" -lt 30 ] && REMAIN=30
        ( run_limited "$REMAIN" "$OUT/ux.log" node "$HERE/takeover-ux.mjs" "$ROOT" "$OUT" --budget "$((REMAIN - 5))" --browser "$BROWSER" ) &
        P_UX=$!
      fi
      wait "$P_RT" 2>/dev/null
      [ -n "$P_UX" ] && wait "$P_UX" 2>/dev/null
      tail -n1 "$OUT/runtime.log" 2>/dev/null
      [ -f "$OUT/ux.log" ] && tail -n1 "$OUT/ux.log" 2>/dev/null
    else
      log "④ 未获允许启动项目：跳过运行时与前端取证（接口 / 页面只来自静态扫描）"
    fi

    log "⑤ 合并 → facts.json"
    node "$HERE/takeover-merge.mjs" "$ROOT" "$OUT"

    log "⑥ 事实逐行写入 active/（带 file:line 出处）"
    node "$HERE/takeover-write.mjs" "$ROOT" "$OUT"
    echo "TAKEOVER_FACTS=ok elapsed=$(( $(ts) - T0 ))s"
    ;;

  finish)
    T0="$(ts)"
    [ -f "$OUT/facts.json" ] || { log "无 facts.json，先跑 facts"; exit 4; }

    log "⑦ 复核（事实区块漂移自动写回 / 幽灵项 / 占位）"
    bash "$HERE/takeover-audit.sh" "$ROOT" "$OUT" > "$OUT/audit.txt" 2>&1
    AUDIT_RC=$?
    grep -E '^(DRIFT_FIXED|AUDIT)=' "$OUT/audit.txt" | tr '\n' ' '; echo

    log "⑧ 生成静态文档站"
    if [ -f "$HERE/takeover-docs-build.mjs" ]; then
      node "$HERE/takeover-docs-build.mjs" "$OUT" "$ROOT/.cc-code/docs-site" || log "文档站生成失败，见上方错误"
    else
      log "文档站生成器缺失，跳过"
    fi

    PORT="none"
    if [ -f "$HERE/takeover-serve.sh" ] && [ -d "$ROOT/.cc-code/docs-site" ]; then
      SERVE_OUT="$(bash "$HERE/takeover-serve.sh" start "$ROOT" 2>/dev/null || true)"
      PORT="$(echo "$SERVE_OUT" | sed -n 's/^PORT=//p' | head -n1)"
      [ -n "$PORT" ] || PORT="none"
    fi

    log "⑨ 结果表"
    [ -f "$HERE/takeover-report.sh" ] && bash "$HERE/takeover-report.sh" "$ROOT" "$PORT"
    echo "TAKEOVER_FINISH=ok audit_rc=$AUDIT_RC elapsed=$(( $(ts) - T0 ))s"
    ;;

  refresh)
    # check-fix 符合后：只重跑静态取证 + 合并 + 事实区块 + 文档站；不启动项目、不跑前端（保持分钟级以内）
    T0="$(ts)"
    [ -d "$OUT" ] && [ -f "$OUT/facts.json" ] || { log "该项目没做过接管取证，无需重建"; echo "TAKEOVER_REFRESH=skip"; exit 0; }
    node "$HERE/takeover-buckets.mjs" "$ROOT" "$OUT" >/dev/null || exit 3
    node "$HERE/takeover-static.mjs" "$ROOT" "$OUT" >/dev/null
    node "$HERE/takeover-graph.mjs" "$ROOT" "$OUT" >/dev/null
    node "$HERE/takeover-merge.mjs" "$ROOT" "$OUT" >/dev/null
    node "$HERE/takeover-write.mjs" "$ROOT" "$OUT" >/dev/null
    [ -f "$HERE/takeover-docs-build.mjs" ] && node "$HERE/takeover-docs-build.mjs" "$OUT" "$ROOT/.cc-code/docs-site" >/dev/null 2>&1
    echo "TAKEOVER_REFRESH=ok elapsed=$(( $(ts) - T0 ))s"
    ;;

  *)
    echo "用法: takeover-run.sh facts|finish|refresh <project_root>"; exit 4 ;;
esac
