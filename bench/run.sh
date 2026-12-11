#!/usr/bin/env bash
# cc-code 基准测试：跑一个场景（串行、隔离），结束后调用 collect.mjs 统计并写结果。
#   bash bench/run.sh <场景号> [第几次，缺省 1] [组：cc | chat | chatplus]
# 给了组 = 对比测试（vs）模式：工作目录 .work/vs-<组>-<场景>-<次>，结果写 results/vs/<组>/；
#   cc 用 prompts，chat / chatplus 用场景 vs.chat（不加载插件、删掉 .cc-code、CLAUDE.md 只放宪法，每段需求末尾加固定句）；
#   prompts 每项可为字符串或 {text, newSession}；每个会话的最后一句之后，由 judge.mjs 判是否停下等人，
#   是则自动续一句「继续，做完并自测」（每次运行最多 2 次，记入 interventions.txt）；最后的回复判定写 judge.json。
# 工作目录 bench/.work/<场景号>-<次>（git 忽略）；插件用当前仓库（--plugin-dir），关掉已安装的 cc-code。
# 场景定义 bench/scenarios/<场景号>.json：fixture（bench/fixtures/ 下的目录，null = 空项目）、setup（可选，
# 在工作目录里运行的脚本）、prompts（第一条开新会话，其余在同一会话里续）、interrupt（可选：阶段到 when 时
# 杀掉会话，再用 resume 开新会话续跑）。
set -uo pipefail

ID="${1:?用法: bash bench/run.sh <场景号> [第几次] [组]}"
N="${2:-1}"
GROUP="${3:-}"
case "$GROUP" in ''|cc|chat|chatplus) ;; *) echo "组只能是 cc / chat / chatplus"; exit 2 ;; esac
BENCH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$BENCH/.." && pwd)"
SC="$BENCH/scenarios/$ID.json"
# 基准测试用的模型由环境变量 BENCH_MODEL 指定（具体模型名）；不写死，避免把私有网关名带进仓库。
# 不设 BENCH_MODEL 时用 CLI 默认模型。子 agent 的 model 是 sonnet/haiku 别名，
# ~/.claude/settings.json 的 env 块会覆盖继承环境，所以设置 BENCH_MODEL 时还要用 --settings
#（更高优先级）再把这三个别名覆盖到同一模型，否则 dev/checker 仍走旧的别名模型。
BENCH_MODEL="${BENCH_MODEL:-}"
MFLAG=()
if [ -n "$BENCH_MODEL" ]; then
  export ANTHROPIC_DEFAULT_SONNET_MODEL="$BENCH_MODEL"
  export ANTHROPIC_DEFAULT_OPUS_MODEL="$BENCH_MODEL"
  export ANTHROPIC_DEFAULT_HAIKU_MODEL="$BENCH_MODEL"
  MFLAG=(--model "$BENCH_MODEL")
  VS_SETTINGS="{\"enabledPlugins\":{\"cc-code@cc-code-marketplace\":false},\"env\":{\"ANTHROPIC_DEFAULT_SONNET_MODEL\":\"$BENCH_MODEL\",\"ANTHROPIC_DEFAULT_OPUS_MODEL\":\"$BENCH_MODEL\",\"ANTHROPIC_DEFAULT_HAIKU_MODEL\":\"$BENCH_MODEL\"}}"
else
  VS_SETTINGS='{"enabledPlugins":{"cc-code@cc-code-marketplace":false}}'
fi
[ -f "$SC" ] || { echo "没有场景：$SC"; exit 2; }
if [ -n "$GROUP" ]; then
  W="$BENCH/.work/vs-$GROUP-$ID-$N"
  case "$GROUP" in cc) OFF=0 ;; chat) OFF=300 ;; chatplus) OFF=600 ;; esac
  export BENCH_RESULTS_DIR="${BENCH_RESULTS_DIR:-$BENCH/results/vs/$GROUP}"
else
  W="$BENCH/.work/$ID-$N"
  OFF=0
fi
APORT=$(( 3400 + OFF + ${ID#S} * 20 + N ))
CHAT=0
case "$GROUP" in chat|chatplus) CHAT=1 ;; esac
META="$W/.bench"

field() { node -e 'const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const v=process.argv[2].split(".").reduce((o,k)=>o==null?o:o[k],s);if(v!=null)process.stdout.write(typeof v==="string"?v:JSON.stringify(v))' "$SC" "$1"; }

FIXTURE="$(field fixture)"
SETUP="$(field setup)"
NPROMPT="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).prompts.length)' "$SC")"
WHEN="$(field interrupt.when)"
RESUME="$(field interrupt.resume)"

# 上一次同名运行留下的进程（工作目录在本工作目录下的）先清掉，避免占着端口或占着文件句柄。
if [ -d "$W" ]; then
  lsof -d cwd -Fpn 2>/dev/null | awk -v w="$W/" '/^p/{pid=substr($0,2)} /^n/{if (index(substr($0,2)"", w)==1) print pid}' | sort -u | while IFS= read -r p; do kill -KILL "$p" 2>/dev/null || true; done
  sleep 0.3
fi
rm -rf "$W"
mkdir -p "$W"
if [ -n "$FIXTURE" ]; then
  [ -d "$BENCH/fixtures/$FIXTURE" ] || { echo "没有 fixture：$FIXTURE"; exit 2; }
  cp -R "$BENCH/fixtures/$FIXTURE/." "$W/"
fi
cd "$W"
if [ "$CHAT" = 1 ]; then
  node -e '
    const fs = require("fs");
    const files = (JSON.parse(fs.readFileSync(process.argv[1], "utf8")).vs || {}).files || {};
    for (const [to, from] of Object.entries(files)) fs.copyFileSync(from, to);
  ' "$SC" || { echo "拷 vs.files 失败"; exit 2; }
  rm -rf .cc-code .claude
  { printf '# CLAUDE.md\n\n'; sed -n '/^## 一、/,$p' "$REPO/CLAUDE.md"; } > CLAUDE.md
fi
grep -rlE '3301|3399' . 2>/dev/null | while IFS= read -r f; do sed -i '' -E "s/3301|3399/$APORT/g" "$f"; done
git init -q
[ -f package.json ] || echo '{}' > package.json
git add -A && git -c user.email=b@b -c user.name=bench commit -qm "fixture" >/dev/null
if [ "$CHAT" = 0 ]; then bash "$REPO/scripts/init.sh" >/dev/null || { echo "init 失败"; exit 2; }; fi
if [ -n "$SETUP" ]; then bash "$BENCH/scenarios/$SETUP" "$W" "$REPO" || { echo "setup 失败"; exit 2; }; fi
git add -A && git -c user.email=b@b -c user.name=bench commit -qm "setup" >/dev/null 2>&1 || true
mkdir -p "$META"
printf '.bench/\nnode_modules/\n.codegraph/\ntest-results/\nplaywright-report/\n' >> .git/info/exclude
[ -n "$GROUP" ] && printf '%s\n' "$GROUP" > "$META/group.txt"
# 审查用的 playwright 与被测项目无关：项目里没有就用仓库里备好的一份，免得 chat 的工作目录里找不到。
if [ -z "${BENCH_PLAYWRIGHT:-}" ] && [ -d "$BENCH/.work/playwright-deps/node_modules/playwright" ]; then
  export BENCH_PLAYWRIGHT="$BENCH/.work/playwright-deps/node_modules"
fi

claude_run() {
  if [ "$CHAT" = 1 ]; then
    CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=3600000 claude -p ${MFLAG[@]+"${MFLAG[@]}"} --settings "$VS_SETTINGS" \
      --permission-mode bypassPermissions --output-format stream-json --verbose "$@" < /dev/null
    return
  fi
  CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=3600000 claude -p ${MFLAG[@]+"${MFLAG[@]}"} --plugin-dir "$REPO" --settings "$VS_SETTINGS" \
    --permission-mode bypassPermissions --output-format stream-json --verbose "$@" < /dev/null
}
sid_of() { grep -v '^Ignoring' "$1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const l of s.split("\n")){try{const j=JSON.parse(l);if(j.session_id){console.log(j.session_id);return}}catch{}}})'; }
prompt_at() { node -e 'const p=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).prompts[+process.argv[2]];process.stdout.write((typeof p==="string"?p:p.text).replace(/3301|3399/g, process.argv[3]))' "$SC" "$1" "$APORT"; }
# vs 模式的 prompts：每行一个 JSON {text,newSession}，已替换端口、已加组的固定句
vs_prompts() {
  node -e '
    const [sc, group, port] = process.argv.slice(1);
    const s = JSON.parse(require("fs").readFileSync(sc, "utf8"));
    const suffix = { chat: "\n\n做完后自己验证，确认满足需求再结束。", chatplus: "\n\n先写测试，再实现，跑通全部测试再结束。" }[group] || "";
    const list = group === "cc" ? s.prompts : (s.vs || {}).chat || [];
    for (const p of list) {
      const o = typeof p === "string" ? { text: p, newSession: false } : { text: p.text, newSession: !!p.newSession };
      o.text = o.text.replace(/3301|3399/g, port) + suffix;
      console.log(JSON.stringify(o));
    }' "$SC" "$GROUP" "$APORT"
}
last_text() { node -e '
  let t = "";
  for (const l of require("fs").readFileSync(process.argv[1], "utf8").split("\n")) { try { const j = JSON.parse(l); if (j.type === "result" && typeof j.result === "string") t = j.result; } catch {} }
  process.stdout.write(t);' "$1" 2>/dev/null; }
stage_now() { node -e 'try{console.log(JSON.parse(require("fs").readFileSync(".cc-code/.runtime/state.json","utf8")).stage||"")}catch{console.log("")}'; }

T0=$(date +%s)
: > "$META/sessions.txt"
P0="$(prompt_at 0)"

if [ -n "$GROUP" ]; then
  INTER=0
  K=0
  SID=""
  PL=()
  while IFS= read -r line; do PL+=("$line"); done < <(vs_prompts)
  TOTAL=${#PL[@]}
  auto_continue() {
    while :; do
      last_text "$META/s$K.jsonl" > "$META/last.txt"
      ST="$(node "$BENCH/judge.mjs" "$META/last.txt" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).status||"")}catch{console.log("")}})')"
      [ "$ST" = waiting ] && [ "$INTER" -lt 2 ] || break
      INTER=$((INTER + 1))
      claude_run --resume "$SID" -- "继续，做完并自测" >> "$META/s$K.jsonl" 2>> "$META/s$K.err"
    done
  }
  i=0
  while [ "$i" -lt "$TOTAL" ]; do
    TEXT="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).text)' "${PL[$i]}")"
    NEW="$(node -e 'process.stdout.write(String(JSON.parse(process.argv[1]).newSession))' "${PL[$i]}")"
    if [ "$i" -eq 0 ] || [ "$NEW" = true ]; then
      K=$((K + 1))
      claude_run -- "$TEXT" > "$META/s$K.jsonl" 2> "$META/s$K.err"
      SID="$(sid_of "$META/s$K.jsonl")"
      echo "$SID" >> "$META/sessions.txt"
    else
      claude_run --resume "$SID" -- "$TEXT" >> "$META/s$K.jsonl" 2>> "$META/s$K.err"
    fi
    NEXT_NEW=false
    if [ $((i + 1)) -lt "$TOTAL" ]; then NEXT_NEW="$(node -e 'process.stdout.write(String(JSON.parse(process.argv[1]).newSession))' "${PL[$((i + 1))]}")"; fi
    if [ $((i + 1)) -eq "$TOTAL" ] || [ "$NEXT_NEW" = true ]; then auto_continue; fi
    i=$((i + 1))
  done
  echo "$INTER" > "$META/interventions.txt"
  last_text "$META/s$K.jsonl" > "$META/final.txt"
  node "$BENCH/judge.mjs" "$META/final.txt" > "$META/judge.json" 2>/dev/null || true
elif [ -n "$WHEN" ]; then
  ( set -m; claude_run -- "$P0" > "$META/s1.jsonl" 2> "$META/s1.err"
    SID="$(sid_of "$META/s1.jsonl")"
    i=1; while [ "$i" -lt "$NPROMPT" ]; do claude_run --resume "$SID" -- "$(prompt_at $i)" >> "$META/s1.jsonl" 2>> "$META/s1.err"; i=$((i+1)); done ) &
  BG=$!
  KILLED=0
  while kill -0 "$BG" 2>/dev/null; do
    if [ "$(stage_now)" = "$WHEN" ] && [ -f .cc-code/.runtime/gate.json ]; then
      sleep 5
      pkill -TERM -P "$BG" 2>/dev/null; kill -TERM "$BG" 2>/dev/null
      pkill -TERM -f "claude -p .*--plugin-dir $REPO.*$(printf '%s' "$P0" | head -c 40)" 2>/dev/null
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
