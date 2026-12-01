#!/usr/bin/env bash
# cc-code 基准测试：跑一个场景（串行、隔离），结束后调用 collect.mjs 统计并写结果。
#   bash bench/run.sh <场景号> [第几次，缺省 1]
# 工作目录 bench/.work/<场景号>-<次>（git 忽略）；插件用当前仓库（--plugin-dir），关掉已安装的 cc-code。
# 场景定义 bench/scenarios/<场景号>.json：fixture（bench/fixtures/ 下的目录，null = 空项目）、setup（可选，
# 在工作目录里运行的脚本）、prompts（第一条开新会话，其余在同一会话里续）、interrupt（可选：阶段到 when 时
# 杀掉会话，再用 resume 开新会话续跑）。
set -uo pipefail

ID="${1:?用法: bash bench/run.sh <场景号> [第几次]}"
N="${2:-1}"
BENCH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$BENCH/.." && pwd)"
SC="$BENCH/scenarios/$ID.json"
[ -f "$SC" ] || { echo "没有场景：$SC"; exit 2; }
W="$BENCH/.work/$ID-$N"
APORT=$(( 3400 + ${ID#S} * 20 + N ))
META="$W/.bench"

field() { node -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const v=process.argv[2].split(".").reduce((o,k)=>o==null?o:o[k],s);if(v!=null)process.stdout.write(typeof v==="string"?v:JSON.stringify(v))' "$SC" "$1"; }

FIXTURE="$(field fixture)"
SETUP="$(field setup)"
NPROMPT="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).prompts.length)' "$SC")"
WHEN="$(field interrupt.when)"
RESUME="$(field interrupt.resume)"

rm -rf "$W"
mkdir -p "$W"
if [ -n "$FIXTURE" ]; then
  [ -d "$BENCH/fixtures/$FIXTURE" ] || { echo "没有 fixture：$FIXTURE"; exit 2; }
  cp -R "$BENCH/fixtures/$FIXTURE/." "$W/"
fi
cd "$W"
grep -rlE '3301|3399' . 2>/dev/null | while IFS= read -r f; do sed -i '' -E "s/3301|3399/$APORT/g" "$f"; done
git init -q
[ -f package.json ] || echo '{}' > package.json
git add -A && git -c user.email=b@b -c user.name=bench commit -qm "fixture" >/dev/null
bash "$REPO/scripts/init.sh" >/dev/null || { echo "init 失败"; exit 2; }
if [ -n "$SETUP" ]; then bash "$BENCH/scenarios/$SETUP" "$W" "$REPO" || { echo "setup 失败"; exit 2; }; fi
git add -A && git -c user.email=b@b -c user.name=bench commit -qm "setup" >/dev/null 2>&1 || true
mkdir -p "$META"
printf '.bench/\n' >> .git/info/exclude

claude_run() {
  CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=3600000 claude -p --plugin-dir "$REPO" --settings '{"enabledPlugins":{"cc-code@cc-code-marketplace":false}}' \
    --permission-mode bypassPermissions --output-format stream-json --verbose "$@" < /dev/null
}
sid_of() { grep -v '^Ignoring' "$1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const l of s.split("\n")){try{const j=JSON.parse(l);if(j.session_id){console.log(j.session_id);return}}catch{}}})'; }
prompt_at() { node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).prompts[+process.argv[2]].replace(/3301|3399/g, process.argv[3]))' "$SC" "$1" "$APORT"; }
stage_now() { node -e 'try{console.log(JSON.parse(require("fs").readFileSync(".cc-code/.runtime/state.json","utf8")).stage||"")}catch{console.log("")}'; }

T0=$(date +%s)
: > "$META/sessions.txt"
P0="$(prompt_at 0)"

if [ -n "$WHEN" ]; then
  ( set -m; claude_run -- "$P0" > "$META/s1.jsonl" 2> "$META/s1.err"
    SID="$(sid_of "$META/s1.jsonl")"
    i=1; while [ "$i" -lt "$NPROMPT" ]; do claude_run --resume "$SID" -- "$(prompt_at $i)" >> "$META/s1.jsonl" 2>> "$META/s1.err"; i=$((i+1)); done ) &
  BG=$!
  KILLED=0
  while kill -0 "$BG" 2>/dev/null; do
    if [ "$(stage_now)" = "$WHEN" ] && [ -f .cc-code/.runtime/gate.json ]; then
      sleep 5
      pkill -TERM -P "$BG" 2>/dev/null; kill -TERM "$BG" 2>/dev/null
      pkill -TERM -f "claude -p --plugin-dir $REPO.*$(printf '%s' "$P0" | head -c 40)" 2>/dev/null
      KILLED=1
      break
    fi
    sleep 2
  done
  wait "$BG" 2>/dev/null
  sid_of "$META/s1.jsonl" >> "$META/sessions.txt"
  echo "interrupted=$KILLED at=$(( $(date +%s) - T0 ))" > "$META/interrupt.txt"
  bash "$REPO/scripts/check-scope.sh" stop >/dev/null 2>&1 || true
  claude_run -- "$RESUME" > "$META/s2.jsonl" 2> "$META/s2.err"
  sid_of "$META/s2.jsonl" >> "$META/sessions.txt"
else
  claude_run -- "$P0" > "$META/s1.jsonl" 2> "$META/s1.err"
  SID="$(sid_of "$META/s1.jsonl")"
  echo "$SID" >> "$META/sessions.txt"
  i=1
  while [ "$i" -lt "$NPROMPT" ]; do
    claude_run --resume "$SID" -- "$(prompt_at $i)" >> "$META/s1.jsonl" 2>> "$META/s1.err"
    i=$((i+1))
  done
fi

echo "$(( $(date +%s) - T0 ))" > "$META/seconds.txt"
bash "$REPO/scripts/check-scope.sh" stop >/dev/null 2>&1 || true
node "$BENCH/collect.mjs" "$W" "$SC"
