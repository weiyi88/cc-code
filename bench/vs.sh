#!/usr/bin/env bash
# 对比测试：CC / CHAT / CHAT+ 同题交替并发跑，结束后按 vs.mjs 出判定。
#   N=3 SCEN="S1 S2 S4 S5 S9" VS_GROUPS="cc chat chatplus" PAR=6 bash bench/vs.sh
# 任务顺序：第几次 → 场景 → 组（组在最内层交替，保证三组在同一时段跑）。
set -uo pipefail
BENCH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
N="${N:-3}"
SCEN="${SCEN:-S1 S2 S4 S5 S9}"
GRPS="${VS_GROUPS:-cc chat chatplus}"
JOBS=()
n=1
while [ "$n" -le "$N" ]; do
  for s in $SCEN; do for g in $GRPS; do JOBS+=("$s#$n#$g"); done; done
  n=$((n + 1))
done
PAR="${PAR:-6}" bash "$BENCH/par.sh" "${JOBS[@]}"
node "$BENCH/vs.mjs" "$BENCH/results/vs"
