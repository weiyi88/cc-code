#!/usr/bin/env bash
# cc-code 检测范围与检测脚本工具（零 LLM）。项目根 = 当前目录（需含 .cc-code/）。
#
#   scope              本次改动：当前工作区（含未提交）对比远端主干；无远端回退本机上次「符合」的基线。写 changed.list
#   assertions         本次需求改动里新增 / 改写的断言号（写 assertions.list）；无远端时 = 全部断言
#   covers [清单]      每条断言对照 test/check/<模块码>/covers.list：REUSE（脚本可复用）/ STALE（断言原文改了）/ NEW（没有脚本）
#   covers-write <模块码> <断言号> <脚本相对路径>
#                      登记一条断言脚本（指纹现算）；模块目录缺 run.sh 时从插件模板生成。
#                      同模块并发登记用目录锁 .covers.lock 串行，异常退出也释放
#   register [模块码...]
#                      统一登记检测脚本（检测员只写脚本）：复制 check-lib.mjs 到 test/check/，
#                      对模块目录下每个 A-*.mjs 跑 node --check，失败输出 SYNTAX <断言号> <错误>；
#                      通过的按 covers-write 登记指纹；最后 REGISTERED <n>；有 SYNTAX 退出码 1
#   redgreen           红绿验证：读 .runtime/base.json，在 git worktree 里起改动前的旧版本，
#                      用当前项目的检测脚本逐条跑旧版本：失败 RED / 通过 GREEN / 缺脚本 MISSING；
#                      旧版起不来、提交不存在、断言超时或脚本故障记 UNVERIFIED（不当作 RED）。
#                      优先级 GREEN > UNVERIFIED > MISSING > ok；结尾 REDGREEN=ok | green <n> | skip | unverified | missing <n>
#                      只有 REDGREEN=ok 或 skip 退出 0，其余退出 1
#   browser            打印浏览器环境（eval 使用）：PLAYWRIGHT_SKIP_BROWSER_GC=1 与 CC_BROWSER_CHANNEL
#                      （有系统 Chrome = chrome，没有 = 空，需先 install-browser）
#   install-browser    没有系统 Chrome 时用项目里的 playwright 安装 chromium
#   deps [深度]        依赖改动文件的文件（codegraph，缺省 2 层；未安装则跳过）
#   rerun [模块码...]  重跑检测脚本（不给模块码 = 全部模块）；任一失败退出码 1。
#                      每个脚本硬超时 CC_CHECK_TIMEOUT 秒（缺省 60），超时连同子进程一起杀掉，脚本本身串行；
#                      模板 run.sh 可按 profile check.parallelism（CC_CHECK_PARALLELISM，1–16，默认 1）在模块内并行。
#                      运行前复制 check-lib.mjs，并导出 profile 环境与 CC_START_CMD（prd/_index.md「七、项目命令」的「启动」行）。
#                      核对覆盖数与输出结构：空覆盖、缺 run.sh、漏跑、无 TOTAL、TOTAL 不符、退出码与失败数矛盾、
#                      失败行与 FAILED 不符、异常退出码、失败行含脚本故障特征 → INCOMPLETE/MISSING 且退出 2，不算通过
#   gate [--chain 链路] [模块码...]
#                      检测闸门：一条命令串起 读配置 → 停旧应用 → 安装 → 登记 → 核对 → 空环境反证 → 零注释 → 构建 → 浏览器 → 启动 → 重跑 → 先红后绿。
#                      配置取 profile.mjs env（环境变量 > .cc-code/profile.json > 默认值），每次现读；配置有误 → BAD 行 + GATE=profile-bad。
#                      链路缺省取 .runtime/state.json，模块缺省取 spec.mjs regress。stderr 是进度，stdout 只有结果行：
#                      SYNTAX / WEAK / MISSING / VACUOUS（应用不在时也通过的脚本）/ COMMENT / FAIL / FLAKY / RED / GREEN / UNVERIFIED / INCOMPLETE。
#                      所有需修复失败（业务 fail、脚本、零注释、安装 / 构建 / 启动、需修的 GREEN、无法核实等）共用同一任务的失败轮数：
#                      任务键优先 state.taskId，否则 plan；上限 = min(3, profile fixRounds / CC_FIX_ROUNDS，缺省 3)。
#                      同一批只计一轮，首次失败即第 1 轮；prepare 成功不清零，跨阶段、跨重启持久，换 plan 不重置。
#                      未达上限时在结果行之前输出 NEXT=fix k/n | diagnose k/n | rewrite k/n（脚本统一 rewrite），stop 时输出 NEXT=stop n/n、
#                      HUMAN_REQUIRED；此后任意 gate（含 prepare / run）只输出 NEXT=stop n/n、HUMAN_REQUIRED、GATE=human-required，
#                      不改 gate.json、不启动应用。脚本与零注释不降级、不转 WARN，失败或未运行不得算 PASS。
#                      diagnose = 第 2 轮起有断言连续两轮都失败（逐条看，不要求整体相同），并跟一行 PREMISE <这些断言号>，
#                      工作流对它们先攻前提（写下上一轮修复依据的前提并只读验证）再修。
#                      零注释：feature / debug 只查 base.json 之后的新增行。
#                      最后一行 GATE=pass n/n | fail 失败数/总数（业务非 HUMAN 时前一行 CC_BASE_URL=，应用保持运行）| scripts | comments n | green n |
#                      unverified | human-required | install-failed | build-failed（后附日志末 20 行）| port-busy 端口 |
#                      app-down（后附日志末 20 行）| lint-failed | profile-bad。
#                      项目命令取 prd/_index.md「七、项目命令」的安装 / 构建 / 启动 / 地址（- / — / 空 / 以「无」或括号开头 = 没有）。
#                      每次写 .runtime/gate.json 并 state.mjs note 一行摘要；pass / prepared 退出 0，其余退出 1。
#                      gate.json 保留原结构，新增 taskId / failureRound / humanRequired；原 fixRound / scriptRound / commentTries 与统一轮数一致。
#                      commentModules 与 comments 等长：每处注释所在文件的模块码（owners 计算，
#                      .cc-code/test/check/<码>/ 下取 <码>，归不到模块写 -）
#   gate --stage prepare|run [--chain 链路] [模块码...]
#                      分两段跑（每段都在 10 分钟内）：不给 --stage = 整段。
#                      prepare 跑到构建为止（读配置 → 停旧应用 → 安装 → 登记 → 核对 → 空环境反证 → 零注释 → 构建），
#                      顺利时最后一行 GATE=prepared <脚本总数>、退出 0，gate.json 的 result = prepared（轮数不变）；
#                      中途失败的输出与计数和整段相同。已 HUMAN_REQUIRED 的续跑直接拒绝。
#                      run 从浏览器开始（浏览器 → 启动 → 重跑 → 先红后绿 → 停应用），链路与模块缺省取 prepare 记下的；
#                      gate.json 不是 prepared、plan 或 taskId 与 state.json 不同、或给的链路 / 模块与 prepare 不同时
#                      只输出 GATE=not-prepared、退出 1，不写 gate.json、不计轮数；其余结果与整段相同，seconds 两段累计
#   finish pass|fail [--scope 范围说明] [--note 一句结果] [--modules "A B"]
#                      一条命令收尾。pass：要求 gate result=pass、非 HUMAN_REQUIRED、先红后绿 status 为 ok 或 skip、
#                      plan 与 taskId 匹配、账本未达人工处理；满足后模块（缺省 = 全部「待开发」）逐个 set-status 已完成 →
#                      pass → state advance done；否则 FINISH=error 且不改任何状态。
#                      fail：stop → fail <n>（n = gate.json 的 failed + syntax + weak + missing + vacuous，至少 1）→ state advance blocked，
#                      保留 gate 证据。阶段不对（pass 要检测中，fail 要检测中或执行中）不做任何改动。
#                      两者都原子写 .runtime/report.json：
#                      result / chain / plan / scope / note / total / passed / failed / flaky / redgreen{status,red,green} /
#                      fixRound / scriptRound / failureRound / humanRequired / comments / commentModules / commentStatus /
#                      modulesDone / changedFiles / seconds；
#                      changedFiles = 相对 base.json 的 commit（没有就 HEAD）的改动 + 未跟踪非忽略文件，
#                      去掉 .cc-code/.runtime/ 与 .cc-code/status.md，最多 200 个。
#                      stdout 只有一行 FINISH=pass|fail report=.cc-code/.runtime/report.json；任一步失败 FINISH=error <步骤>、退出 1
#   stop               停掉 gate 留下的应用（.runtime/app.pid 的进程组），没有就静默退出 0
#   pass [范围说明]    检测符合：基线前移，写入状态
#   fail <n> [说明]    检测不符合（n 项）：写入状态
#   verify             退出码 0 符合且指纹一致 / 1 未检测 / 2 不符合 / 3 过期 / 4 非 cc-code 项目
#
# 产物落 .cc-code/.runtime/check/（不入 git）。指纹 = 全部源文件 + 需求文件内容摘要，只看内容。
# 断言指纹 = 该断言号所在需求原文行的摘要，按完整编号匹配（A-LG-1 不会匹配到 A-LG-10）。
set -euo pipefail

SUB="${1:-}"
if [ $# -gt 0 ]; then shift; fi

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(pwd)"
CC="$ROOT/.cc-code"
RUN="$CC/.runtime/check"
TAB="$(printf '\t')"
RUNNER_TEMPLATE="$HERE/../templates/run.sh"
LIB_TEMPLATE="$HERE/../templates/check-lib.mjs"

if [ ! -d "$CC" ]; then
  echo "检测：不适用（当前目录没有 .cc-code/）"
  exit 4
fi
mkdir -p "$RUN"

hash_stdin() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 | cut -c1-12
  elif command -v sha256sum >/dev/null 2>&1; then
    sha256sum | cut -c1-12
  else
    cksum | awk '{print $1 "-" $2}'
  fi
}

in_git() {
  command -v git >/dev/null 2>&1 && git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1
}

spec_files() {
  if [ -d "$CC/prd" ]; then
    find "$CC/prd" -maxdepth 1 -type f -name '*.md' -print | LC_ALL=C sort
  fi
  if [ -f "$CC/design.md" ]; then printf '%s\n' "$CC/design.md"; fi
  return 0
}

id_pattern() {
  printf '(^|[^A-Za-z0-9-])%s([^0-9]|$)' "$1"
}

fingerprint_of() {
  local pat
  pat="$(id_pattern "$1")"
  { spec_files | while IFS= read -r f; do grep -hE "$pat" "$f" || true; done; } | LC_ALL=C sort | hash_stdin
}

is_spec_path() {
  case "$1" in
    .cc-code/prd/*.md|.cc-code/design.md) return 0 ;;
  esac
  return 1
}

spec_rel_paths() {
  spec_files | sed "s#^$ROOT/##"
}

spec_diff_git() {
  local B="$1"
  if [ -d "$ROOT/.cc-code/prd" ]; then
    git -C "$ROOT" diff --unified=0 "$B" -- .cc-code/prd 2>/dev/null || true
  fi
  return 0
}

spec_untracked_content() {
  git -C "$ROOT" ls-files --others --exclude-standard -- .cc-code/prd 2>/dev/null \
    | while IFS= read -r P; do
        if is_spec_path "$P"; then cat "$ROOT/$P" 2>/dev/null || true; fi
      done
  return 0
}

trunk_ref() {
  local t
  t="$(git -C "$ROOT" symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##' || true)"
  if [ -z "$t" ]; then
    if git -C "$ROOT" show-ref --verify --quiet refs/remotes/origin/master 2>/dev/null; then t="master"
    elif git -C "$ROOT" show-ref --verify --quiet refs/remotes/origin/main 2>/dev/null; then t="main"
    fi
  fi
  if [ -n "$t" ] && git -C "$ROOT" show-ref --verify --quiet "refs/remotes/origin/$t" 2>/dev/null; then
    printf 'origin/%s' "$t"
  fi
}

hash_paths() {
  local list="$RUN/.paths.tmp" out="$RUN/.hashes.tmp"
  cat > "$list"
  if [ ! -s "$list" ]; then
    rm -f "$list" "$out"
    return 0
  fi
  if in_git; then
    (cd "$ROOT" && git hash-object --no-filters --stdin-paths < "$list" > "$out")
  else
    (cd "$ROOT" && while IFS= read -r p; do hash_stdin < "$p"; done < "$list" > "$out")
  fi
  paste "$out" "$list"
  rm -f "$list" "$out"
}

list_code_files() {
  if in_git; then
    (cd "$ROOT" && git ls-files -co --exclude-standard | LC_ALL=C sort > "$RUN/.all.tmp"
     git ls-files -d | LC_ALL=C sort > "$RUN/.del.tmp"
     LC_ALL=C comm -23 "$RUN/.all.tmp" "$RUN/.del.tmp")
    rm -f "$RUN/.all.tmp" "$RUN/.del.tmp"
  else
    (cd "$ROOT" && find . \( -name node_modules -o -name .git -o -name .cc-code -o -name .codegraph \
        -o -name dist -o -name build -o -name .next -o -name .venv -o -name __pycache__ \
        -o -name coverage -o -name target \) -prune -o -type f -print | sed 's#^\./##' | LC_ALL=C sort)
  fi | { grep -v -e '^\.cc-code/' -e '^\.codegraph/' -e '^node_modules/' -e '^\.git/' || true; } | while IFS= read -r p; do
    if [ -f "$ROOT/$p" ]; then printf '%s\n' "$p"; fi
  done
}

build_manifest() {
  {
    list_code_files | hash_paths
    spec_rel_paths | hash_paths | awk -F'\t' '{ printf "%s\tSPEC:%s\n", $1, $2 }'
  } | LC_ALL=C sort -t "$TAB" -k2,2 > "$RUN/manifest.now"
}

fingerprint_now() {
  hash_stdin < "$RUN/manifest.now"
}

state_get() {
  [ -f "$RUN/state" ] && sed -n "s/^$1=//p" "$RUN/state" | head -1 || true
}

state_write() {
  { printf 'result=%s\n' "$1"; printf 'fingerprint=%s\n' "$2"; printf 'date=%s\n' "$(date +%F)"; printf 'scope=%s\n' "$3"; } > "$RUN/state"
}

scope_git() {
  local BASE="$1"
  (cd "$ROOT" && git diff --name-status -z "$BASE" HEAD 2>/dev/null || true) | while IFS= read -r -d '' st; do
    IFS= read -r -d '' p || true
    case "$st" in
      D*) : ;;
      *) printf '%s\n' "$p" ;;
    esac
  done > "$RUN/.cand.tmp"
  (cd "$ROOT" && git status --porcelain -uall 2>/dev/null || true) | while IFS= read -r line; do
    printf '%s\n' "$(printf '%s' "$line" | cut -c4-)"
  done >> "$RUN/.cand.tmp"
  LC_ALL=C sort -u "$RUN/.cand.tmp" | grep -v -e '/$' -e '^\.codegraph/' -e '^node_modules/' -e '^\.git/' -e '^\.cc-code/\.runtime/' -e '^$' > "$RUN/.cand2.tmp" || true
  mv "$RUN/.cand2.tmp" "$RUN/.cand.tmp"

  : > "$RUN/changed.list"
  while IFS= read -r p; do
    [ -n "$p" ] || continue
    if is_spec_path "$p"; then
      printf 'S\t%s\n' "$p" >> "$RUN/changed.list"
      continue
    fi
    case "$p" in .cc-code/*) continue ;; esac
    if [ -f "$ROOT/$p" ]; then DISK="$(hash_stdin < "$ROOT/$p")"; else DISK=""; fi
    if git -C "$ROOT" cat-file -e "$BASE:$p" 2>/dev/null; then
      BHASH="$(git -C "$ROOT" show "$BASE:$p" 2>/dev/null | hash_stdin)"
    else
      BHASH=""
    fi
    if [ -z "$DISK" ] && [ -z "$BHASH" ]; then
      continue
    elif [ -z "$BHASH" ]; then
      printf 'A\t%s\n' "$p" >> "$RUN/changed.list"
    elif [ -z "$DISK" ]; then
      printf 'D\t%s\n' "$p" >> "$RUN/changed.list"
    elif [ "$DISK" != "$BHASH" ]; then
      printf 'M\t%s\n' "$p" >> "$RUN/changed.list"
    fi
  done < "$RUN/.cand.tmp"
  LC_ALL=C sort -t "$TAB" -k2,2 -o "$RUN/changed.list" "$RUN/changed.list"
  rm -f "$RUN/.cand.tmp"
}

scope_baseline() {
  awk -F'\t' 'NR==FNR { b[$2]=$1; next } { n[$2]=$1 }
    END {
      for (p in n) {
        spec = (substr(p,1,5) == "SPEC:"); q = spec ? substr(p,6) : p
        if (!(p in b)) printf "%s\t%s\n", (spec ? "S" : "A"), q
        else if (b[p] != n[p]) printf "%s\t%s\n", (spec ? "S" : "M"), q
      }
      for (p in b) if (!(p in n)) {
        spec = (substr(p,1,5) == "SPEC:"); q = spec ? substr(p,6) : p
        printf "%s\t%s\n", (spec ? "S" : "D"), q
      }
    }' "$RUN/baseline.manifest" "$RUN/manifest.now" | LC_ALL=C sort -t "$TAB" -k2,2 > "$RUN/changed.list"
}

ensure_check_lib() {
  local dst="$CC/test/check/check-lib.mjs"
  mkdir -p "$CC/test/check"
  if [ -f "$LIB_TEMPLATE" ] && ! cmp -s "$LIB_TEMPLATE" "$dst"; then
    cp "$LIB_TEMPLATE" "$dst.tmp.$$"
    mv "$dst.tmp.$$" "$dst"
  fi
  return 0
}

proj_cmd() {
  local v=""
  if [ -f "$CC/prd/_index.md" ]; then
    v="$(awk -F'|' -v key="$1" '
      /^## / { sec = ($0 ~ /^## 七/) }
      sec && NF >= 4 {
        k = $2; gsub(/^[ \t]+|[ \t]+$/, "", k)
        if (k == key) { v = $3; gsub(/`/, "", v); gsub(/^[ \t]+|[ \t]+$/, "", v); print v; exit }
      }' "$CC/prd/_index.md")"
  fi
  case "$v" in -|—|无*|"（"*|"("*) v="" ;; esac
  printf '%s' "$v"
}

start_cmd() {
  local c=""
  if [ -n "${CC_START_CMD:-}" ]; then
    printf '%s' "$CC_START_CMD"
    return 0
  fi
  c="$(proj_cmd 启动)"
  if [ -z "$c" ]; then c="npm start"; fi
  printf '%s' "$c"
}

free_port() {
  node -e 'const s=require("net").createServer();s.listen(0,()=>{const p=s.address().port;s.close(()=>console.log(p))})'
}

run_script() {
  case "$1" in
    *.mjs|*.js|*.cjs) node "$1" ;;
    *.ts) npx --no-install tsx "$1" ;;
    *.py) python3 "$1" ;;
    *.sh) bash "$1" ;;
    *) echo "不认识的脚本类型：$1"; return 2 ;;
  esac
}

# 硬超时跑一个脚本（需 set -m：脚本自成进程组，超时连同子进程一起杀）。
# 用法：run_limited <脚本> <秒> <工作目录> [变量=值...]；输出写 <工作目录>/out，超时返回 124
run_limited() {
  local script="$1" limit="$2" w="$3" pid wd rc=0
  shift 3
  rm -f "$w/timeout"
  (cd "$ROOT" && for kv in "$@"; do export "$kv"; done && run_script "$script") < /dev/null > "$w/out" 2>&1 &
  pid=$!
  ( sleep "$limit"; : > "$w/timeout"; kill -TERM -"$pid"; sleep 2; kill -KILL -"$pid" ) > /dev/null 2>&1 &
  wd=$!
  wait "$pid" 2>/dev/null || rc=$?
  kill -TERM -"$wd" 2>/dev/null || true
  wait "$wd" 2>/dev/null || true
  kill -KILL -"$pid" 2>/dev/null || true
  if [ -f "$w/timeout" ]; then return 124; fi
  return "$rc"
}

group_stop() {
  local p="${1:-}" i=0
  if [ -z "$p" ]; then return 0; fi
  kill -TERM -"$p" 2>/dev/null || kill -TERM "$p" 2>/dev/null || true
  while [ "$i" -lt 30 ] && { kill -0 -"$p" 2>/dev/null || kill -0 "$p" 2>/dev/null; }; do sleep 0.1; i=$((i + 1)); done
  kill -KILL -"$p" 2>/dev/null || true
  kill -KILL "$p" 2>/dev/null || true
  return 0
}

APP_PID_FILE="$CC/.runtime/app.pid"
app_stop() {
  local p=""
  if [ -f "$APP_PID_FILE" ]; then p="$(tr -cd '0-9' < "$APP_PID_FILE")"; fi
  if [ -n "$p" ]; then group_stop "$p"; fi
  rm -f "$APP_PID_FILE"
  return 0
}

url_up() {
  node -e 'fetch(process.argv[1],{redirect:"manual",signal:AbortSignal.timeout(1000)}).then(()=>process.exit(0),()=>process.exit(1))' "$1" 2>/dev/null
}

url_part() {
  node -e '
    try {
      const u = new URL(process.argv[1]);
      const k = process.argv[2];
      if (k === "explicit") console.log(u.port);
      else if (k === "port") console.log(u.port || (u.protocol === "https:" ? "443" : "80"));
      else console.log(u.hostname.replace(/^\[|\]$/g, ""));
    } catch { console.log("") }' "$1" "$2"
}

port_taken() {
  node -e '
    const s = require("net").connect({ host: process.argv[1], port: Number(process.argv[2]) });
    s.setTimeout(1000);
    s.on("connect", () => { s.destroy(); process.exit(0) });
    s.on("timeout", () => { s.destroy(); process.exit(1) });
    s.on("error", () => process.exit(1));' "$1" "$2" 2>/dev/null
}

# 端口被占时：占用进程的工作目录都在本项目里 = 本项目遗留的进程（上一次检测或子 agent 留下的），清掉后放行；
# 有一个在项目外 = 别人的服务，不清，仍报 port-busy。
port_reclaim() {
  local port="$1" pid cwd real i=0
  real="$(cd "$ROOT" 2>/dev/null && pwd -P)" || return 1
  [ -n "$real" ] || return 1
  [ -n "$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null)" ] || return 1
  for pid in $(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null); do
    cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1)"
    case "$cwd/" in
      "$real/"*) ;;
      *) return 1 ;;
    esac
  done
  for pid in $(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null); do kill -TERM "$pid" 2>/dev/null || true; done
  while [ "$i" -lt 40 ] && port_taken localhost "$port"; do sleep 0.1; i=$((i + 1)); done
  if port_taken localhost "$port"; then
    for pid in $(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null); do kill -KILL "$pid" 2>/dev/null || true; done
    sleep 0.3
  fi
  ! port_taken localhost "$port"
}

script_of() {
  local id="$1" mod cv line
  mod="$(printf '%s' "$id" | sed -nE 's/^A-([A-Za-z0-9]+)-[0-9]+$/\1/p')"
  [ -n "$mod" ] || return 0
  cv="$CC/test/check/$mod/covers.list"
  line=""
  if [ -f "$cv" ]; then line="$(awk -F'\t' -v id="$id" '$1 == id { print $3; exit }' "$cv")"; fi
  if [ -n "$line" ] && [ -f "$ROOT/$line" ]; then
    printf '%s' "$line"
  elif [ -f "$CC/test/check/$mod/$id.mjs" ]; then
    printf '%s' ".cc-code/test/check/$mod/$id.mjs"
  fi
  return 0
}

LOCKED=0
LOCK=""
CV=""
covers_unlock() {
  if [ -n "$CV" ]; then rm -f "$CV.tmp.$$"; fi
  if [ "$LOCKED" = 1 ]; then rmdir "$LOCK" 2>/dev/null || true; LOCKED=0; fi
  return 0
}

covers_write_one() {
  local mod="$1" id="$2" script="$3" d tries fp
  d="$CC/test/check/$mod"
  mkdir -p "$d"
  LOCK="$d/.covers.lock"
  CV="$d/covers.list"
  trap 'covers_unlock' EXIT
  trap 'covers_unlock; exit 130' INT
  trap 'covers_unlock; exit 143' TERM
  trap 'covers_unlock; exit 129' HUP
  tries=0
  while :; do
    if mkdir "$LOCK" 2>/dev/null; then LOCKED=1; break; fi
    tries=$((tries + 1))
    if [ "$tries" -gt 300 ]; then
      echo "covers.list 被占用超过 30 秒：${LOCK}（确认没有其它登记在进行后删除该目录）"
      exit 3
    fi
    sleep 0.1
  done
  if [ ! -f "$d/run.sh" ] && [ -f "$RUNNER_TEMPLATE" ]; then
    cp "$RUNNER_TEMPLATE" "$d/run.sh"
    chmod +x "$d/run.sh"
  fi
  fp="$(fingerprint_of "$id")"
  {
    if [ -f "$CV" ]; then awk -F'\t' -v id="$id" '$1 != id' "$CV"; fi
    printf '%s\t%s\t%s\n' "$id" "$fp" "$script"
  } | LC_ALL=C sort > "$CV.tmp.$$"
  mv "$CV.tmp.$$" "$CV"
  covers_unlock
  COVERS_FP="$fp"
}

profile_env() {
  local out
  if [ -n "${CC_PROFILE_LOADED:-}" ]; then return 0; fi
  out="$(CC_ROOT="$ROOT" node "$HERE/profile.mjs" env 2>/dev/null)" || return 0
  eval "$out"
  export CC_PROFILE_LOADED=1
  return 0
}

G_APP=""
G_KEEP=0
G_DONE=0
G_PLAN=""
G_FIX=0
G_SCRIPT=0
G_COMMENT=0
G_FAILROUND=0
G_HUMAN=0
G_MAX=3
G_RECORDED=0
G_PREMISE=""
G_ADDR=""
G_CSTAT="ok"
G_NEXT=""
G_W=""
G_T0=0
G_TOTAL=0
G_PASSED=0
G_MEASURED=0
G_RG="skip"
G_EXTRA=""
G_STEP=0
G_CHAIN=""
G_MODS=""
G_INPUT=""
G_AUTO_BROWSER=0
G_PREDICT=""

gate_proof() (
  if [ "$G_AUTO_BROWSER" = 1 ]; then unset CC_BROWSER_CHANNEL; fi
  node "$HERE/spec.mjs" gate-proof "$1" "$G_CHAIN" "$G_MODS"
)

shadow_evidence() {
  build_manifest || return 1
  node "$HERE/lib/evidence.mjs" "$ROOT" "$RUN/manifest.now" "$G_MODS" "$1"
}

gate_say() {
  G_STEP=$((G_STEP + 1))
  printf '[gate %s] %s\n' "$G_STEP" "$*" >&2
}

gate_ids() {
  printf '%s\n' "$1" | { grep -E "^$2 " || true; } | while IFS= read -r line; do
    printf '%s\n' "$line"
    local id
    id="$(printf '%s\n' "$line" | awk '{ print $2 }')"
    if ! grep -qxF "$id" "$G_W/$3" 2>/dev/null; then printf '%s\n' "$id" >> "$G_W/$3"; fi
  done
  return 0
}

gate_count() {
  if [ -f "$G_W/$1" ]; then wc -l < "$G_W/$1" | tr -d ' '; else echo 0; fi
}

gate_write() {
  local note
  G_DONE=1
  note="$(node -e '
    const fs = require("fs");
    const [w, result, total, passed, rg, secs, out, extra, plan, fix, script, comment, cstat, chain, mods, failure, human, inputHash, measured] = process.argv.slice(1);
    const ids = n => { try { return fs.readFileSync(`${w}/${n}`, "utf8").split("\n").map(s => s.trim()).filter(Boolean) } catch { return [] } };
    let state = {};
    try { state = JSON.parse(fs.readFileSync(require("path").join(require("path").dirname(out), "state.json"), "utf8")); } catch {}
    const failed = new Set(ids("failed")), flaky = new Set(ids("flaky"));
    const checks = ids("covers").map(row => row.split("\t")[0]).filter(id => /^A-[A-Z0-9]+-\d+$/.test(id)).map(id => ({
      id, status: failed.has(id) ? "fail" : !Number(measured) || Number(measured) !== Number(total) ? "unverified" : flaky.has(id) ? "flaky" : "pass"
    }));
    const j = {
      result, total: Number(total), measured: Number(measured), passed: Number(passed), inputHash, checks,
      visual: fs.existsSync(`${w}/visual`) ? JSON.parse(fs.readFileSync(`${w}/visual`, "utf8")) : null,
      shadow: (() => { try { return JSON.parse(fs.readFileSync(`${w}/shadow`, "utf8")); } catch { return null; } })(),
      failed: ids("failed"), flaky: ids("flaky"), syntax: ids("syntax"), weak: ids("weak"),
      missing: ids("missing"), vacuous: ids("vacuous"),
      comments: ids("comments"), commentModules: ids("commentmods"), commentStatus: cstat,
      redgreen: { status: rg, red: ids("red"), green: ids("green") },
      chain, modules: mods.split(" ").filter(Boolean),
      plan, taskId: typeof state.taskId === "string" ? state.taskId : "", fixRound: Number(fix), scriptRound: Number(script), commentTries: Number(comment),
      failureRound: Number(failure), humanRequired: human === "1",
      lastFailed: result === "fail" ? ids("failed") : ids("lastfailed"),
      diagnosed: (() => { try { return fs.readFileSync(`${w}/diagnosed`, "utf8").trim() } catch { return "" } })(),
      seconds: Number(secs),
    };
    const body = JSON.stringify(j, null, 2) + "\n";
    fs.writeFileSync(out + ".tmp", body);
    fs.renameSync(out + ".tmp", out);
    if (inputHash && inputHash !== "unmanaged" && ["prepared", "pass"].includes(result)) {
      fs.writeFileSync(out + ".sha256.tmp", require("crypto").createHash("sha256").update(body).digest("hex"));
      fs.renameSync(out + ".sha256.tmp", out + ".sha256");
    }
    const rgText = rg === "skip" ? "跳过" : rg === "old-app-down" ? `旧版起不来（RED ${j.redgreen.red.length}）` : rg === "unverified" ? "旧版无法核实" : rg === "missing" ? "旧版断言脚本缺失" : `RED ${j.redgreen.red.length} / GREEN ${j.redgreen.green.length}`;
    const head = `检测 ${j.passed}/${j.total}`;
    const lines = {
      pass: `${head}｜先红后绿 ${rgText}｜反证 ${j.vacuous.length}`,
      fail: `${head}（失败 ${j.failed.length}：${j.failed.slice(0, 5).join("、")}${j.failed.length > 5 ? "…" : ""}）｜第 ${j.failureRound} 次失败`,
      green: `${head}｜先红后绿 ${rgText}（GREEN 可疑）`,
      unverified: `${head}｜先红后绿 ${rgText}（无法核实）`,
      scripts: `检测脚本不合格：语法 ${j.syntax.length} / 薄弱 ${j.weak.length} / 缺失 ${j.missing.length} / 反证 ${j.vacuous.length}`,
      comments: `代码有注释 ${j.comments.length} 处`,
      "profile-bad": "profile 配置有误，没跑检测",
      "install-failed": "安装依赖失败",
      "build-failed": "构建失败",
      "port-busy": `端口 ${extra} 已被占用，应用没启动`,
      "app-down": "应用起不来",
      "lint-failed": "需求体检不过，没跑检测",
      prepared: `检测准备完成（脚本 ${j.total} 个）`,
      "human-required": "已达到失败轮数上限，需要人工处理",
      interrupted: "检测中断",
    };
    console.log(`检测闸门：${lines[result] || result}`);' \
    "$G_W" "$1" "$G_TOTAL" "$G_PASSED" "$G_RG" "$(( $(date +%s) - G_T0 ))" "$CC/.runtime/gate.json" "$G_EXTRA" \
    "$G_PLAN" "$G_FIX" "$G_SCRIPT" "$G_COMMENT" "$G_CSTAT" "$G_CHAIN" "$G_MODS" "$G_FAILROUND" "$G_HUMAN" "$G_INPUT" "$G_MEASURED" 2>/dev/null)" || return 1
  if [ -n "$note" ]; then node "$HERE/state.mjs" note "$note" > /dev/null 2>&1 || true; fi
  return 0
}

gate_app_stop() {
  if [ -n "$G_APP" ]; then
    group_stop "$G_APP"
    rm -f "$APP_PID_FILE"
    G_APP=""
  fi
  return 0
}

gate_cleanup() {
  if [ "$G_KEEP" != 1 ]; then gate_app_stop; fi
  if [ -n "$G_W" ] && [ "$G_DONE" != 1 ]; then gate_write interrupted; fi
  if [ -n "$G_W" ]; then rm -rf "$G_W"; fi
  G_W=""
  return 0
}

gate_effective_max() {
  local max="${CC_FIX_ROUNDS:-3}"
  case "$max" in ''|*[!0-9]*) max=3 ;; esac
  if [ "$max" -gt 3 ]; then max=3; fi
  if [ "$max" -lt 1 ]; then max=1; fi
  printf '%s' "$max"
}

gate_failure_kind() {
  case "$1" in
    fail) printf 'fail' ;;
    scripts) printf 'scripts' ;;
    comments) printf 'comments' ;;
    green) printf 'green' ;;
    unverified) printf 'unverified' ;;
    *) printf 'env' ;;
  esac
}

gate_record() {
  local kind="$1" result="$2" max new human=0 diagnose=0 diagnosed=""
  if [ "$G_RECORDED" = 1 ]; then return 0; fi
  G_RECORDED=1
  max="$(gate_effective_max)"
  new=$((G_FAILROUND + 1))
  if [ "$new" -ge "$max" ]; then new="$max"; human=1; fi
  G_PREMISE=""
  if [ "$kind" = fail ] && [ "$new" -gt 1 ] && [ "$new" -lt "$max" ] && [ -s "$G_W/lastfailed" ]; then
    G_PREMISE="$( { LC_ALL=C comm -12 <(LC_ALL=C sort -u "$G_W/failed" 2>/dev/null || true) <(LC_ALL=C sort -u "$G_W/lastfailed") || true; } | tr '\n' ' ' | sed 's/ *$//')"
    if [ -n "$G_PREMISE" ]; then
      diagnosed="$(cat "$G_W/diagnosed" 2>/dev/null || true)"
      if [ "$diagnosed" != "$G_PREMISE" ]; then
        printf '%s\n' "$G_PREMISE" > "$G_W/diagnosed"
        diagnose=1
      fi
    fi
  fi
  G_FAILROUND="$new"
  G_HUMAN="$human"
  G_MAX="$max"
  G_FIX="$new"
  G_SCRIPT="$new"
  G_COMMENT="$new"
  if [ "$human" = 1 ]; then
    G_NEXT="stop $max/$max"
  elif [ "$kind" = scripts ]; then
    G_NEXT="rewrite $new/$max"
  elif [ "$kind" = fail ] && [ "$diagnose" = 1 ]; then
    G_NEXT="diagnose $new/$max"
  else
    G_NEXT="fix $new/$max"
  fi
  diagnosed="$(cat "$G_W/diagnosed" 2>/dev/null || true)"
  if ! node "$HERE/lib/gate-ledger.mjs" record "$CC/.runtime" "$new" "$human" "$max" "$result" "$G_W/failed" "$diagnosed" "${G_NEXT%% *}" "$G_INPUT" > "$G_W/record.out"; then
    G_HUMAN=1
    G_NEXT="stop $new/$max"
    printf 'UNVERIFIED 失败轮次未能可靠写入，停止执行\n'
  fi
  return 0
}

gate_end() {
  local result="$1" line="$2" log="${3:-}" kind="" current actual
  if [ "$result" = pass ] || [ "$result" = prepared ]; then
    if [ "$G_INPUT" != unmanaged ] && { ! current="$(gate_proof end)" || [ "$current" != "$G_INPUT" ]; }; then
      printf 'UNVERIFIED 验收期间输入发生变化\n'
      result=unverified
      line='GATE=unverified'
    fi
  fi
  if [ -n "$G_PREDICT" ]; then
    actual=fail
    if [ "$result" = pass ]; then actual=pass; fi
    if ! printf '%s\n' "$G_PREDICT" | shadow_evidence "$actual" > "$G_W/shadow" 2>/dev/null; then
      gate_say '预测对照不可用，以实际验收结果为准'
    fi
  fi
  case "$result" in
    fail|scripts|comments|green|unverified|install-failed|build-failed|app-down|port-busy|lint-failed|profile-bad)
      kind="$(gate_failure_kind "$result")"
      gate_record "$kind" "$result"
      printf 'NEXT=%s\n' "$G_NEXT"
      if [ "$kind" = fail ] && [ "${G_NEXT%% *}" = diagnose ] && [ -n "$G_PREMISE" ]; then
        printf 'PREMISE %s\n' "$G_PREMISE"
      fi
      if [ "$G_HUMAN" = 1 ]; then
        printf 'HUMAN_REQUIRED\n'
      fi
      if [ "$kind" = fail ] && [ "$G_HUMAN" != 1 ]; then
        if [ -n "$G_APP" ]; then G_KEEP=1; fi
        printf 'CC_BASE_URL=%s\n' "${G_ADDR:-}"
      fi
      ;;
  esac
  if ! gate_write "$result"; then
    printf 'UNVERIFIED 无法写入本轮验收证据\nHUMAN_REQUIRED\nGATE=human-required\n'
    exit 1
  fi
  printf '%s\n' "$line"
  if [ -n "$log" ] && [ -f "$log" ]; then tail -n 20 "$log"; fi
  if [ "$result" = pass ] || [ "$result" = prepared ]; then exit 0; fi
  exit 1
}

gate_missing() {
  printf 'MISSING %s\n' "$1"
  if ! grep -qxF "$1" "$G_W/missing" 2>/dev/null; then printf '%s\n' "$1" >> "$G_W/missing"; fi
}

gate_covers() {
  local x n
  : > "$G_W/covers"
  : > "$G_W/modtotal"
  for x in $1; do
    n=0
    if [ -f "$CC/test/check/$x/covers.list" ]; then
      n="$(awk 'NF { c++ } END { print c + 0 }' "$CC/test/check/$x/covers.list")"
      { grep -v '^[[:space:]]*$' "$CC/test/check/$x/covers.list" || true; } >> "$G_W/covers"
    fi
    printf '%s %s\n' "$x" "$n" >> "$G_W/modtotal"
  done
  G_TOTAL="$(wc -l < "$G_W/covers" | tr -d ' ')"
  return 0
}

gate_covers_check() {
  local m n bad=0 any=0 id fp script
  while read -r m n; do
    [ -n "$m" ] || continue
    any=1
    if [ "${n:-0}" -eq 0 ]; then
      gate_missing "$m/modules"
      bad=1
    elif [ ! -f "$CC/test/check/$m/run.sh" ]; then
      gate_missing "$m/run"
      bad=1
    fi
  done < "$G_W/modtotal"
  while IFS="$TAB" read -r id fp script; do
    [ -n "$id" ] || continue
    if [ -z "$script" ] || [ ! -f "$ROOT/$script" ]; then
      gate_missing "$id"
      bad=1
    fi
  done < "$G_W/covers"
  if [ "$any" = 0 ] || [ "$G_TOTAL" -eq 0 ]; then
    gate_missing modules
    bad=1
  fi
  return "$bad"
}

gate_comment_modules() {
  node -e '
    const fs = require("fs");
    const { spawnSync } = require("child_process");
    const [spec, inF, outF] = process.argv.slice(1);
    const refs = fs.readFileSync(inF, "utf8").split("\n").map(s => s.trim()).filter(Boolean);
    let common = null;
    const commonCodes = () => {
      if (common) return common;
      common = [];
      const r = spawnSync("node", [spec, "modules"], { encoding: "utf8" });
      try { common = JSON.parse(r.stdout).filter(m => m.common).map(m => m.code) } catch {}
      return common;
    };
    const owner = f => {
      const m = f.match(/^\.cc-code\/test\/check\/([^/]+)\/./);
      if (m) return m[1];
      const r = spawnSync("node", [spec, "owners", f], { encoding: "utf8" });
      const out = r.status === 0 ? r.stdout : "";
      if (!out || /^UNOWNED=/m.test(out)) return "-";
      const mods = ((out.match(/^MODULES=(.*)$/m) || [])[1] || "").split(",").map(s => s.trim()).filter(Boolean);
      if (!mods.length) return "-";
      if (/^ESCALATE=yes/m.test(out)) {
        const c = commonCodes().filter(x => mods.includes(x));
        return c.length ? c.join(",") : "-";
      }
      return mods.join(",");
    };
    const cache = new Map();
    const res = refs.map(r => {
      const f = r.replace(/:\d+$/, "");
      if (!cache.has(f)) cache.set(f, owner(f));
      return cache.get(f);
    });
    fs.writeFileSync(outF, res.join("\n") + "\n");' "$HERE/spec.mjs" "$G_W/comments" "$G_W/commentmods" 2>/dev/null \
    || awk '{ print "-" }' "$G_W/comments" > "$G_W/commentmods"
  return 0
}

gate_main() {
  local chain="" mods="" stage="" prep="" pchain="" pmods="" psecs=0 x base out rc install build addr start host port eport limit dead id fp script end curMax
  while [ $# -gt 0 ]; do
    case "$1" in
      --chain) chain="${2:-}"; shift; if [ $# -gt 0 ]; then shift; fi ;;
      --chain=*) chain="${1#--chain=}"; shift ;;
      --stage) stage="${2:-}"; shift; if [ $# -gt 0 ]; then shift; fi ;;
      --stage=*) stage="${1#--stage=}"; shift ;;
      *) mods="$mods ${1//,/ }"; shift ;;
    esac
  done
  case "$stage" in
    ''|prepare|run) ;;
    *) echo "用法: check-scope.sh gate [--stage prepare|run] [--chain 链路] [模块码...]"; exit 64 ;;
  esac
  mods="$(for x in $mods; do printf '%s\n' "$x"; done | LC_ALL=C sort -u | tr '\n' ' ' | sed 's/ *$//')"
  profile_env

  block="$(node "$HERE/lib/gate-ledger.mjs" human "$CC/.runtime")" || { printf 'HUMAN_REQUIRED\nGATE=human-required\n'; exit 1; }
  read -r x blockRound blockMax <<EOF2
$block
EOF2
  if [ "$x" = 1 ]; then
    case "$blockMax" in ''|*[!0-9]*|0) blockMax="$blockRound" ;; esac
    case "$blockMax" in ''|*[!0-9]*|0) blockMax=3 ;; esac
    if [ "$blockMax" -gt 3 ]; then blockMax=3; fi
    curMax="$(gate_effective_max)"
    if [ "$blockMax" -gt "$curMax" ]; then blockMax="$curMax"; fi
    blockRound="$blockMax"
    printf 'NEXT=stop %s/%s\n' "$blockRound" "$blockRound"
    printf 'HUMAN_REQUIRED\n'
    printf 'GATE=human-required\n'
    exit 1
  fi

  if [ "$stage" = run ]; then
    prep="$(node -e '
      const fs = require("fs");
      const [sf, gf, chain, mods] = process.argv.slice(1);
      let s = {}, g = null;
      try { s = JSON.parse(fs.readFileSync(sf, "utf8")) } catch {}
      try { g = JSON.parse(fs.readFileSync(gf, "utf8")) } catch {}
      const norm = a => [...new Set(a)].sort().join(" ");
      const gm = g && Array.isArray(g.modules) ? norm(g.modules) : "";
      const ok = g && g.result === "prepared" && (g.plan || "") === (s.plan || "")
        && (String(s.taskId || "") === String(g.taskId || ""))
        && (!chain || chain === (g.chain || "")) && (!mods || norm(mods.split(" ").filter(Boolean)) === gm);
      if (!ok) { console.log("no"); process.exit(0) }
      console.log(["ok", g.chain || "-", Number.isInteger(g.seconds) ? g.seconds : 0, gm.replace(/ /g, ",") || "-"].join(" "));' \
      "$CC/.runtime/state.json" "$CC/.runtime/gate.json" "$chain" "$mods" 2>/dev/null || echo no)"
    read -r x pchain psecs pmods <<EOF2
$prep
EOF2
    if [ "$x" != ok ]; then
      echo "GATE=not-prepared"
      exit 1
    fi
    if [ "$pchain" = "-" ]; then pchain=""; fi
    if [ "$pmods" = "-" ]; then pmods=""; fi
    chain="$pchain"
    mods="${pmods//,/ }"
  fi

  G_T0="$(( $(date +%s) - psecs ))"
  G_W="$(mktemp -d "${TMPDIR:-/tmp}/cc-gate.XXXXXX")"
  trap 'G_RC=$?; gate_cleanup; exit "$G_RC"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  trap 'exit 129' HUP
  set -m
  export PLAYWRIGHT_SKIP_BROWSER_GC=1

  profile_env
  out="$(node "$HERE/lib/gate-ledger.mjs" load "$CC/.runtime" "$G_W" "$([ "$stage" = run ] && echo 1 || echo 0)")" || { G_DONE=1; printf 'HUMAN_REQUIRED\nGATE=human-required\n'; exit 1; }
  read -r G_PLAN G_STATE_CHAIN G_FAILROUND G_HUMAN G_MAX G_TKEY <<< "$out"
  if [ "$G_PLAN" = "-" ]; then G_PLAN=""; fi
  if [ "$G_STATE_CHAIN" = "-" ]; then G_STATE_CHAIN=""; fi
  if [ "$G_HUMAN" = 1 ]; then
    case "$G_MAX" in ''|*[!0-9]*|0) G_MAX="${G_FAILROUND:-3}" ;; esac
    case "$G_MAX" in ''|*[!0-9]*|0) G_MAX=3 ;; esac
    if [ "$G_MAX" -gt 3 ]; then G_MAX=3; fi
    curMax="$(gate_effective_max)"
    if [ "$G_MAX" -gt "$curMax" ]; then G_MAX="$curMax"; fi
    G_FAILROUND="$G_MAX"
    G_DONE=1
    printf 'NEXT=stop %s/%s\n' "$G_FAILROUND" "$G_FAILROUND"
    printf 'HUMAN_REQUIRED\n'
    printf 'GATE=human-required\n'
    exit 1
  fi
  G_FIX="$G_FAILROUND"
  G_SCRIPT="$G_FAILROUND"
  G_COMMENT="$G_FAILROUND"
  if [ "${CC_PROFILE_ERRORS:-0}" != 0 ]; then
    out="$( { CC_ROOT="$ROOT" node "$HERE/profile.mjs" show 2>/dev/null || true; } | { grep '^BAD ' || true; } )"
    if [ -n "$out" ]; then printf '%s\n' "$out"; fi
    gate_end profile-bad "GATE=profile-bad"
  fi
  if [ "$stage" = run ] && [ -f "$G_W/cstat" ]; then G_CSTAT="$(cat "$G_W/cstat")"; fi
  if [ "$stage" != run ]; then
    if [ -z "$chain" ] && [ -n "$G_STATE_CHAIN" ]; then chain="$G_STATE_CHAIN"; fi
    if [ -z "$mods" ]; then
      rc=0
      out="$(node "$HERE/spec.mjs" regress 2>&1)" || rc=$?
      if [ "$rc" -ne 0 ]; then
        printf '%s\n' "$out"
        gate_end lint-failed "GATE=lint-failed"
      fi
      mods="$(printf '%s\n' "$out" | sed -n 's/^MODULES=//p' | tr ',' ' ')"
      mods="$(for x in $mods; do printf '%s\n' "$x"; done | LC_ALL=C sort -u | tr '\n' ' ' | sed 's/ *$//')"
    fi
  fi
  G_CHAIN="$chain"
  G_MODS="$mods"
  if ! G_INPUT="$(gate_proof "${stage:-prepare}")"; then
    if [ "$stage" = run ]; then
      printf 'UNVERIFIED 准备和实测间验收输入已变化\n'
      gate_end unverified 'GATE=unverified'
    fi
    G_DONE=1
    printf 'HUMAN_REQUIRED\nGATE=refused\n'
    exit 1
  fi
  rm -f "$CC/.runtime/gate.json.sha256"
  gate_say "链路 ${chain:--}，模块 ${mods:-（无）}${stage:+，阶段 $stage}"
  if [ -z "$mods" ]; then
    gate_missing modules
    gate_end scripts "GATE=scripts"
  fi

  if [ -f "$APP_PID_FILE" ]; then
    gate_say "停掉上次留下的应用（pid $(tr -cd '0-9' < "$APP_PID_FILE")）"
    app_stop
  fi

  if [ "$stage" = run ]; then
    gate_covers "$mods"
    if ! gate_covers_check; then gate_end scripts "GATE=scripts"; fi
  else
    install="$(proj_cmd 安装)"
    if [ -n "$install" ]; then
      gate_say "安装依赖：$install"
      if ! (cd "$ROOT" && bash -c "$install") < /dev/null > "$CC/.runtime/install.log" 2>&1; then
        gate_end install-failed "GATE=install-failed" "$CC/.runtime/install.log"
      fi
    else
      gate_say "没有安装命令，跳过安装"
    fi

    gate_say "登记检测脚本"
    out="$(bash "$HERE/check-scope.sh" register $mods 2>&1)" || true
    gate_ids "$out" SYNTAX syntax

    gate_say "核对检测脚本"
    rc=0
    out="$(node "$HERE/spec.mjs" lint-scripts $mods 2>&1)" || rc=$?
    gate_ids "$out" WEAK weak
    gate_ids "$out" MISSING missing
    if [ "$rc" -ne 0 ] && [ "$(gate_count weak)" = 0 ] && [ "$(gate_count missing)" = 0 ]; then
      printf '%s\n' "$out"
      gate_end lint-failed "GATE=lint-failed"
    fi

    if [ "$G_INPUT" != unmanaged ] && [ "$(gate_proof registered)" != "$G_INPUT" ]; then
      printf 'UNVERIFIED 登记的检测脚本与批准内容不一致\n'
      gate_end unverified 'GATE=unverified'
    fi
    gate_covers "$mods"
    if ! gate_covers_check; then gate_end scripts "GATE=scripts"; fi

    gate_say "空环境反证（${G_TOTAL} 个脚本，应用不在、新实例起不来时脚本必须失败）"
    dead="$(free_port)"
    while IFS="$TAB" read -r id fp script; do
      if [ -z "$id" ] || [ ! -f "$ROOT/$script" ]; then continue; fi
      if run_limited "$script" 15 "$G_W" "CC_BASE_URL=http://127.0.0.1:$dead" "CC_START_CMD=exit 1" "CC_CHECK_TIMEOUT=15"; then
        echo "VACUOUS $id"
        printf '%s\n' "$id" >> "$G_W/vacuous"
      fi
    done < "$G_W/covers"

    if [ "$(gate_count syntax)" != 0 ] || [ "$(gate_count weak)" != 0 ] || [ "$(gate_count missing)" != 0 ] || [ "$(gate_count vacuous)" != 0 ]; then
      gate_end scripts "GATE=scripts"
    fi

    base=""
    case "$chain" in
      plan-feature|plan-debug)
        base="$(node -e 'try { console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).commit || "") } catch { console.log("") }' "$CC/.runtime/base.json" 2>/dev/null || true)"
        ;;
    esac
    if [ -n "$base" ]; then gate_say "零注释检查（${base:0:7} 之后的新增行）"; else gate_say "零注释检查（全部源文件）"; fi
    out="$(node "$HERE/comments.mjs" --root "$ROOT" ${base:+--base "$base"} 2>/dev/null)" || true
    out="$(printf '%s\n' "$out" | { grep '^COMMENT ' || true; })"
    if [ -n "$out" ]; then
      printf '%s\n' "$out" | awk '{ print $2 }' > "$G_W/comments"
      gate_comment_modules
      G_CSTAT="blocked"
      printf '%s\n' "$out"
      gate_end comments "GATE=comments $(gate_count comments)"
    fi

    build="$(proj_cmd 构建)"
    if [ -n "$build" ]; then
      gate_say "构建：$build"
      if ! (cd "$ROOT" && bash -c "$build") < /dev/null > "$CC/.runtime/build.log" 2>&1; then
        gate_end build-failed "GATE=build-failed" "$CC/.runtime/build.log"
      fi
    else
      gate_say "没有构建命令，跳过构建"
    fi

    if [ "$stage" = prepare ]; then gate_end prepared "GATE=prepared $G_TOTAL"; fi
  fi

  if [ -z "${CC_BROWSER_CHANNEL+x}" ]; then
    G_AUTO_BROWSER=1
    eval "$(bash "$HERE/check-scope.sh" browser)"
  fi
  if [ -z "${CC_BROWSER_CHANNEL:-}" ]; then
    gate_say "浏览器：playwright 自带 chromium（没有可用的系统浏览器或 profile 指定 bundled）"
    bash "$HERE/check-scope.sh" install-browser >&2 || gate_say "浏览器没装上，用到浏览器的脚本会失败"
  else
    gate_say "浏览器：系统 ${CC_BROWSER_CHANNEL}"
  fi

  addr="$(proj_cmd 地址)"
  if [ -z "$addr" ]; then addr="http://localhost:3000"; fi
  G_ADDR="$addr"
  start="${CC_START_CMD:-}"
  if [ -z "$start" ]; then start="$(proj_cmd 启动)"; fi
  if [ -n "$start" ]; then
    host="$(url_part "$addr" host)"
    port="$(url_part "$addr" port)"
    eport="$(url_part "$addr" explicit)"
    if [ -n "$port" ] && port_taken "${host:-localhost}" "$port"; then
      if port_reclaim "$port"; then
        gate_say "端口 $port 上有本项目遗留的进程，已清理"
      else
        G_EXTRA="$port"
        gate_end port-busy "GATE=port-busy $port"
      fi
    fi
    gate_say "启动应用：${start}（${addr}）"
    if [ -n "$eport" ]; then
      (cd "$ROOT" && PORT="$eport" exec bash -c "$start") < /dev/null > "$CC/.runtime/app.log" 2>&1 &
    else
      (cd "$ROOT" && exec bash -c "$start") < /dev/null > "$CC/.runtime/app.log" 2>&1 &
    fi
    G_APP=$!
    disown "$G_APP" 2>/dev/null || true
    printf '%s\n' "$G_APP" > "$APP_PID_FILE"
    limit="${CC_START_TIMEOUT:-120}"
    case "$limit" in ''|*[!0-9]*|0) limit=120 ;; esac
    end=$(( $(date +%s) + limit ))
    rc=1
    while [ "$(date +%s)" -lt "$end" ]; do
      if ! kill -0 -"$G_APP" 2>/dev/null && ! kill -0 "$G_APP" 2>/dev/null; then break; fi
      if url_up "$addr"; then rc=0; break; fi
      sleep 0.5
    done
    if [ "$rc" -ne 0 ]; then gate_end app-down "GATE=app-down" "$CC/.runtime/app.log"; fi
  else
    gate_say "没有启动命令，不启动应用"
  fi

  G_PREDICT="$(shadow_evidence predict 2>/dev/null)" || G_PREDICT=""
  gate_say "跑检测脚本（${addr}）"
  rc=0
  out="$(CC_BASE_URL="$addr" bash "$HERE/check-scope.sh" rerun $mods 2>&1)" || rc=$?
  gate_ids "$out" FAIL failed
  gate_ids "$out" FLAKY flaky
  gate_ids "$out" MISSING missing
  struct=0
  if printf '%s\n' "$out" | grep -qE '^INCOMPLETE '; then struct=1; fi
  if printf '%s\n' "$out" | grep -qE '^RUNMOD .* (INCOMPLETE|MISSING)( |$)'; then struct=1; fi
  runmods="$(printf '%s\n' "$out" | grep -c '^RUNMOD ' || true)"
  modcount="$(printf '%s\n' "$mods" | wc -w | tr -d ' ')"
  if [ "$runmods" -ne "$modcount" ]; then
    printf 'INCOMPLETE modules %s/%s\n' "$runmods" "$modcount"
    printf 'modules\n' >> "$G_W/missing"
    struct=1
  fi
  if [ "$struct" = 1 ]; then
    printf '%s\n' "$out" | grep -E '^INCOMPLETE ' || true
    G_PASSED="$(printf '%s\n' "$out" | awk '
      /^RUNMOD / {
        t = -1; f = -1; ok = ($3 == "PASS" || $3 == "FAIL");
        for (i = 1; i <= NF; i++) {
          if ($i ~ /^total=/) { split($i, a, "="); t = a[2] + 0 }
          if ($i ~ /^failed=/) { split($i, b, "="); f = b[2] + 0 }
        }
        if (ok && t >= 0 && f >= 0 && t >= f) s += t - f
      }
      END { print s + 0 }')"
  else
    G_PASSED=$(( G_TOTAL - $(gate_count failed) ))
    if [ "$G_PASSED" -lt 0 ]; then G_PASSED=0; fi
  fi
  if [ "$struct" = 1 ]; then
    gate_end scripts "GATE=scripts"
  elif [ "$rc" -ne 0 ] || [ "$(gate_count failed)" -gt 0 ]; then
    if [ "$(gate_count failed)" -eq 0 ]; then
      printf 'INCOMPLETE modules rc=%s\n' "$rc"
      printf 'modules\n' >> "$G_W/missing"
      gate_end scripts "GATE=scripts"
    fi
    G_MEASURED="$G_TOTAL"
    gate_end fail "GATE=fail $(gate_count failed)/$G_TOTAL"
  fi
  G_MEASURED="$G_TOTAL"
  if [ "$G_INPUT" != unmanaged ]; then
    if ! CC_BASE_URL="$addr" node "$HERE/spec.mjs" visual-run "$G_INPUT" "$G_W/visual" > "$G_W/visual.log" 2>&1; then
      printf 'UNVERIFIED 视觉实测不符或缺少证据\n'
      gate_end unverified 'GATE=unverified' "$G_W/visual.log"
    fi
    if [ -s "$G_W/visual" ]; then
      node -e 'console.log("VISUAL=" + JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).folder)' "$G_W/visual"
    fi
  fi

  case "$chain" in
    plan-feature|plan-debug)
      gate_app_stop
      gate_say "先红后绿：在旧版本上跑本次新增 / 改动断言"
      rrc=0
      out="$(bash "$HERE/check-scope.sh" redgreen 2>&1)" || rrc=$?
      gate_ids "$out" RED red
      gate_ids "$out" GREEN green
      gate_ids "$out" MISSING missing
      gate_ids "$out" UNVERIFIED unverified
      sw="$(printf '%s\n' "$out" | sed -n 's/^REDGREEN=//p' | tail -n1)"
      if [ -z "$sw" ]; then
        printf 'UNVERIFIED redgreen 输出不完整\n'
        G_RG=unverified
        gate_end unverified "GATE=unverified"
      fi
      has_unv=0
      if [ "$(gate_count unverified)" != 0 ]; then has_unv=1; fi
      case "$sw" in unverified*) has_unv=1 ;; esac
      has_miss=0
      if [ "$(gate_count missing)" != 0 ]; then has_miss=1; fi
      case "$sw" in missing*) has_miss=1 ;; esac
      if [ "$(gate_count green)" != 0 ]; then
        G_RG=green
        gate_end green "GATE=green $(gate_count green)"
      elif [ "$has_unv" = 1 ]; then
        G_RG=unverified
        gate_end unverified "GATE=unverified"
      elif [ "$has_miss" = 1 ]; then
        G_RG=unverified
        gate_end unverified "GATE=unverified"
      elif [ "$sw" = "skip" ] && [ "$rrc" -eq 0 ]; then
        G_RG=skip
      elif [ "$sw" = "ok" ] && [ "$rrc" -eq 0 ]; then
        G_RG=ok
      else
        G_RG=unverified
        gate_end unverified "GATE=unverified"
      fi
      ;;
    *)
      G_RG=skip
      ;;
  esac

  gate_app_stop
  gate_end pass "GATE=pass $G_TOTAL/$G_TOTAL"
}

REPORT_FILE="$CC/.runtime/report.json"

finish_err() {
  echo "FINISH=error $*"
  exit 1
}

finish_main() {
  local mode="${1:-}" scope="" note="" hasnote=0 mods="" hasmods=0 out codes="" c n st visual=""
  local -a adv
  if [ $# -gt 0 ]; then shift; fi
  case "$mode" in
    pass|fail) ;;
    *) echo "用法: check-scope.sh finish pass|fail [--scope 范围说明] [--note 一句结果] [--modules \"A B\"] [--visual 回执或reject]"; exit 64 ;;
  esac
  while [ $# -gt 0 ]; do
    case "$1" in
      --scope) scope="${2:-}"; shift; if [ $# -gt 0 ]; then shift; fi ;;
      --scope=*) scope="${1#--scope=}"; shift ;;
      --note) note="${2:-}"; hasnote=1; shift; if [ $# -gt 0 ]; then shift; fi ;;
      --note=*) note="${1#--note=}"; hasnote=1; shift ;;
      --modules) mods="${2:-}"; hasmods=1; shift; if [ $# -gt 0 ]; then shift; fi ;;
      --modules=*) mods="${1#--modules=}"; hasmods=1; shift ;;
      --visual) visual="${2:-}"; shift; if [ $# -gt 0 ]; then shift; fi ;;
      *) echo "用法: check-scope.sh finish pass|fail [--scope 范围说明] [--note 一句结果] [--modules \"A B\"] [--visual 回执或reject]"; exit 64 ;;
    esac
  done
  rm -f "$REPORT_FILE"

  st="$(node -e 'try { console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).stage || "") } catch { console.log("") }' "$CC/.runtime/state.json" 2>/dev/null || true)"
  case "$mode:$st" in
    pass:checking|fail:checking|fail:executing) ;;
    *) finish_err "state ${st:-none}" ;;
  esac

  if [ "$mode" = pass ]; then
    gp="$(node -e '
      const fs = require("fs");
      const [rt, sf] = process.argv.slice(1);
      let g = {}, s = {};
      try { g = JSON.parse(fs.readFileSync(rt + "/gate.json", "utf8")); } catch {}
      try { s = JSON.parse(fs.readFileSync(sf, "utf8")); } catch {}
      let msg = "ok";
      if (!g || g.result !== "pass") msg = "missing-or-not-pass";
      else if (g.humanRequired === true) msg = "human-required";
      else if (!g.redgreen || !["ok", "skip"].includes(g.redgreen.status)) msg = "unverified";
      else if (String(s.plan || "") !== String(g.plan || "")) msg = "plan-mismatch";
      else if (String(s.taskId || "") !== String(g.taskId || "")) msg = "task-mismatch";
      console.log(msg);' "$CC/.runtime" "$CC/.runtime/state.json" 2>/dev/null || echo error)"
    if [ "$gp" != ok ]; then finish_err "gate $gp"; fi
    lh="$(node "$HERE/lib/gate-ledger.mjs" human "$CC/.runtime")" || finish_err "gate ledger"
    if [ "${lh%% *}" = 1 ]; then finish_err "gate human-round"; fi
    if [ -n "$visual" ]; then
      out="$(node "$HERE/spec.mjs" gate-proof review "$visual" 2>&1)" || finish_err "$out"
    fi
    out="$(node "$HERE/spec.mjs" gate-proof pass 2>&1)" || finish_err "$out"
    if [ "$hasmods" = 1 ]; then
      codes="$(for c in ${mods//,/ }; do printf '%s\n' "$c"; done | awk '!seen[$0]++' | tr '\n' ' ' | sed 's/ *$//')"
    else
      out="$(node "$HERE/spec.mjs" modules --status 待开发 2>/dev/null)" || finish_err modules
      codes="$(printf '%s' "$out" | node -e 'let t = ""; process.stdin.on("data", d => t += d).on("end", () => console.log(JSON.parse(t).map(m => m.code).join(" ")))' 2>/dev/null)" || finish_err modules
    fi
    for c in $codes; do
      node "$HERE/spec.mjs" set-status "$c" 已完成 > /dev/null 2>&1 || finish_err "set-status $c"
    done
    bash "$HERE/check-scope.sh" pass "$scope" > /dev/null 2>&1 || finish_err pass
    adv=(advance done)
  else
    if [ "$visual" = reject ]; then
      node "$HERE/lib/gate-ledger.mjs" reject-visual "$CC/.runtime" > /dev/null || finish_err "visual ledger"
    fi
    bash "$HERE/check-scope.sh" stop > /dev/null 2>&1 || finish_err stop
    n="$(node -e '
      let g = {};
      const read = f => JSON.parse(require("fs").readFileSync(f, "utf8"));
      try {
        const s = read(process.argv[2]), candidate = read(process.argv[1]);
        if ((s.taskId || "") === (candidate.taskId || "") && (s.plan || "") === (candidate.plan || "")) g = candidate;
      } catch {}
      const len = k => Array.isArray(g[k]) ? g[k].length : 0;
      console.log(Math.max(1, ["failed", "syntax", "weak", "missing", "vacuous"].reduce((a, k) => a + len(k), 0)));' "$CC/.runtime/gate.json" "$CC/.runtime/state.json" 2>/dev/null)" || n=1
    case "$n" in ''|*[!0-9]*) n=1 ;; esac
    bash "$HERE/check-scope.sh" fail "$n" "$scope" > /dev/null 2>&1 || finish_err fail
    adv=(advance blocked)
  fi
  if [ "$hasnote" = 1 ]; then adv+=(--note "$note"); fi
  node "$HERE/state.mjs" "${adv[@]}" > /dev/null 2>&1 || finish_err advance

  lh="$(node "$HERE/lib/gate-ledger.mjs" human "$CC/.runtime")" || lh="1 0 0"
  node -e '
    const fs = require("fs");
    const { spawnSync } = require("child_process");
    const [rt, out, result, scope, done, ledger] = process.argv.slice(1);
    const read = f => { try { return JSON.parse(fs.readFileSync(`${rt}/${f}`, "utf8")) || {} } catch { return {} } };
    const candidate = read("gate.json"), s = read("state.json"), b = read("base.json");
    const g = (s.taskId || "") === (candidate.taskId || "") && (s.plan || "") === (candidate.plan || "") ? candidate : {};
    const [locked, round] = ledger.split(" ").map(Number);
    const arr = v => Array.isArray(v) ? v : [];
    const num = v => Number.isFinite(v) ? v : 0;
    const git = a => spawnSync("git", a, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    let changed = [];
    if (git(["rev-parse", "--is-inside-work-tree"]).status === 0) {
      let base = "";
      const c = typeof b.commit === "string" ? b.commit.trim() : "";
      if (c && git(["cat-file", "-e", `${c}^{commit}`]).status === 0) base = c;
      else if (git(["rev-parse", "--verify", "-q", "HEAD"]).status === 0) base = "HEAD";
      const z = r => r.status === 0 ? r.stdout.split("\0").filter(Boolean) : [];
      const files = [
        ...(base ? z(git(["diff", "--name-only", "--no-renames", "-z", base, "--"])) : []),
        ...z(git(["ls-files", "-z", "--others", "--exclude-standard"])),
      ];
      changed = [...new Set(files)]
        .filter(f => !f.startsWith(".cc-code/.runtime/") && f !== ".cc-code/status.md")
        .sort()
        .slice(0, 200);
    }
    const rg = g.redgreen && typeof g.redgreen === "object" ? g.redgreen : {};
    const comments = arr(g.comments);
    const cm = arr(g.commentModules);
    const key = s.taskId ? `task:${s.taskId}` : s.plan ? `plan:${s.plan}` : "default";
    const history = arr(read("gate-failures.json").tasks?.[key]?.history).slice(-3);
    const j = {
      result, chain: s.chain || g.chain || "", plan: s.plan || g.plan || "", scope, note: s.note || "",
      baseCommit: b.commit || null, inputHash: /^[0-9a-f]{64}$/.test(g.inputHash) ? g.inputHash : null,
      checks: arr(g.checks), visual: g.visual || null, failureHistory: history,
      total: num(g.total), measured: num(g.measured), passed: num(g.passed), failed: arr(g.failed), flaky: arr(g.flaky),
      redgreen: { status: rg.status || "skip", red: arr(rg.red), green: arr(rg.green) },
      fixRound: num(g.fixRound), scriptRound: num(g.scriptRound),
      taskId: s.taskId || "", shadow: g.shadow || null,
      failureRound: Math.max(num(g.failureRound), num(round)), humanRequired: s.humanRequired === true || g.humanRequired === true || locked === 1,
      comments, commentModules: comments.map((_, i) => cm[i] || "-"), commentStatus: g.commentStatus || "ok",
      modulesDone: done.split(" ").filter(Boolean),
      changedFiles: changed,
      seconds: num(g.seconds),
    };
    fs.writeFileSync(`${out}.tmp`, JSON.stringify(j, null, 2) + "\n");
    fs.renameSync(`${out}.tmp`, out);' \
    "$CC/.runtime" "$REPORT_FILE" "$mode" "$scope" "$codes" "$lh" > /dev/null 2>&1 || finish_err report

  echo "FINISH=$mode report=.cc-code/.runtime/report.json"
  exit 0
}

case "$SUB" in
  checkpoint-manifest)
    # 模块可并行交接，不能共用范围检查的临时文件。
    RUN="$(mktemp -d "$RUN/progress.XXXXXXXX")"
    trap 'rm -f "$RUN/.paths.tmp" "$RUN/.hashes.tmp" "$RUN/.all.tmp" "$RUN/.del.tmp"; rmdir "$RUN"' EXIT
    list_code_files | hash_paths
    ;;
  scope)
    build_manifest
    FP="$(fingerprint_now)"
    BASE_REF="$(trunk_ref)"
    if [ -n "$BASE_REF" ]; then
      scope_git "$BASE_REF"
      BASE="trunk($BASE_REF)"
    elif [ -f "$RUN/baseline.manifest" ]; then
      scope_baseline
      BASE="exists"
    else
      BASE="none"
      awk -F'\t' '{ if (substr($2,1,5) == "SPEC:") printf "S\t%s\n", substr($2,6); else printf "A\t%s\n", $2 }' \
        "$RUN/manifest.now" | LC_ALL=C sort -t "$TAB" -k2,2 > "$RUN/changed.list"
    fi
    echo "BASELINE=$BASE"
    echo "CHANGED_CODE=$(awk -F'\t' '$1 != "S"' "$RUN/changed.list" | wc -l | tr -d ' ')"
    echo "CHANGED_SPEC=$(awk -F'\t' '$1 == "S"' "$RUN/changed.list" | wc -l | tr -d ' ')"
    echo "FINGERPRINT=$FP"
    echo "LIST=$RUN/changed.list"
    ;;

  assertions)
    BASE_REF="$(trunk_ref)"
    if [ -n "$BASE_REF" ]; then
      spec_diff_git "$BASE_REF" | grep '^+[^+]' > "$RUN/.specdiff.tmp" || true
      spec_untracked_content >> "$RUN/.specdiff.tmp"
    else
      spec_files | while IFS= read -r f; do cat "$f"; done > "$RUN/.specdiff.tmp" || true
    fi
    grep -oE 'A-[A-Z][A-Z0-9]*-[0-9]+' "$RUN/.specdiff.tmp" 2>/dev/null | LC_ALL=C sort -u > "$RUN/assertions.list" || true
    rm -f "$RUN/.specdiff.tmp"
    echo "ASSERTIONS=$(wc -l < "$RUN/assertions.list" | tr -d ' ')"
    echo "LIST=$RUN/assertions.list"
    ;;

  covers)
    AL="${1:-$RUN/assertions.list}"
    if [ ! -f "$AL" ]; then
      echo "用法: check-scope.sh covers [断言号清单]（缺省 $RUN/assertions.list）；清单不存在，先跑 assertions"
      exit 3
    fi
    TOTAL=0; N_REUSE=0; N_STALE=0; N_NEW=0
    while IFS= read -r ID; do
      ID="$(printf '%s' "$ID" | tr -d '[:space:]')"
      [ -n "$ID" ] || continue
      TOTAL=$((TOTAL + 1))
      MOD="$(printf '%s' "$ID" | sed -nE 's/^A-([A-Za-z0-9]+)-[0-9]+$/\1/p')"
      [ -n "$MOD" ] || MOD=UNKNOWN
      CV="$CC/test/check/$MOD/covers.list"
      LINE=""
      if [ -f "$CV" ]; then LINE="$(awk -F'\t' -v id="$ID" '$1 == id { print $2 "\t" $3; exit }' "$CV")"; fi
      if [ -z "$LINE" ]; then
        N_NEW=$((N_NEW + 1))
        echo "NEW $ID"
      else
        SFP="${LINE%%"$TAB"*}"
        SCRIPT="${LINE#*"$TAB"}"
        if [ ! -f "$ROOT/$SCRIPT" ]; then
          N_NEW=$((N_NEW + 1))
          echo "NEW $ID 脚本文件不存在"
        elif [ "$SFP" = "$(fingerprint_of "$ID")" ]; then
          N_REUSE=$((N_REUSE + 1))
          echo "REUSE $ID $SCRIPT"
        else
          N_STALE=$((N_STALE + 1))
          echo "STALE $ID $SCRIPT"
        fi
      fi
    done < "$AL"
    echo "COVERS=ok total=$TOTAL reuse=$N_REUSE stale=$N_STALE new=$N_NEW"
    ;;

  covers-write)
    MOD="${1:-}"; ID="${2:-}"; SCRIPT="${3:-}"
    if [ -z "$MOD" ] || [ -z "$ID" ] || [ -z "$SCRIPT" ]; then
      echo "用法: check-scope.sh covers-write <模块码> <断言号> <脚本相对路径>"
      exit 3
    fi
    if [ ! -f "$ROOT/$SCRIPT" ]; then
      echo "脚本不存在：${SCRIPT}（路径相对项目根）"
      exit 3
    fi
    covers_write_one "$MOD" "$ID" "$SCRIPT"
    FP="$COVERS_FP"
    echo "COVERS-WRITE $ID → $MOD/covers.list 指纹=$FP 脚本=$SCRIPT"
    ;;

  register)
    ensure_check_lib
    if [ $# -gt 0 ]; then
      for M in "$@"; do
        M="${M//,/ }"
        for X in $M; do
          if [ -d "$CC/test/check/$X" ]; then printf '%s\n' "$X"; fi
        done
      done | LC_ALL=C sort -u > "$RUN/.reg.tmp"
    else
      find "$CC/test/check" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sed 's#.*/##' | LC_ALL=C sort > "$RUN/.reg.tmp" || true
    fi
    N_REG=0
    N_SYN=0
    while IFS= read -r MOD; do
      [ -n "$MOD" ] || continue
      D="$CC/test/check/$MOD"
      if [ -f "$D/run.sh" ] && [ -f "$RUNNER_TEMPLATE" ] && ! cmp -s "$RUNNER_TEMPLATE" "$D/run.sh"; then
        cp "$RUNNER_TEMPLATE" "$D/run.sh"
        chmod +x "$D/run.sh"
      fi
      find "$D" -mindepth 1 -maxdepth 1 -type f -name 'A-*.mjs' 2>/dev/null | LC_ALL=C sort > "$RUN/.regf.tmp" || true
      while IFS= read -r F; do
        [ -n "$F" ] || continue
        ID="$(basename "$F" .mjs)"
        if ERR="$(node --check "$F" 2>&1)"; then
          covers_write_one "$MOD" "$ID" ".cc-code/test/check/$MOD/$ID.mjs"
          N_REG=$((N_REG + 1))
        else
          N_SYN=$((N_SYN + 1))
          MSG="$(printf '%s\n' "$ERR" | grep -m1 -E '^[A-Za-z]*Error' || true)"
          if [ -z "$MSG" ]; then MSG="$(printf '%s\n' "$ERR" | grep -m1 -v '^[[:space:]]*$' || true)"; fi
          echo "SYNTAX $ID $MSG"
        fi
      done < "$RUN/.regf.tmp"
    done < "$RUN/.reg.tmp"
    rm -f "$RUN/.reg.tmp" "$RUN/.regf.tmp"
    echo "REGISTERED $N_REG"
    if [ "$N_SYN" -gt 0 ]; then exit 1; fi
    exit 0
    ;;

  browser)
    CHROME=""
    for C in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "$HOME/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; do
      if [ -x "$C" ]; then CHROME="$C"; break; fi
    done
    if [ -z "$CHROME" ]; then
      for C in google-chrome google-chrome-stable chrome; do
        if command -v "$C" >/dev/null 2>&1; then CHROME="$(command -v "$C")"; break; fi
      done
    fi
    echo "export PLAYWRIGHT_SKIP_BROWSER_GC=1"
    if [ -n "$CHROME" ]; then
      echo "export CC_BROWSER_CHANNEL=chrome"
      echo "# 使用系统 Chrome：$CHROME"
    else
      echo "export CC_BROWSER_CHANNEL="
      echo "# 没有系统 Chrome：先运行 bash $HERE/check-scope.sh install-browser"
    fi
    ;;

  install-browser)
    if [ ! -d "$ROOT/node_modules/playwright" ] && [ ! -d "$ROOT/node_modules/playwright-core" ]; then
      echo "项目没有安装 playwright，先按项目命令安装依赖"
      exit 3
    fi
    (cd "$ROOT" && PLAYWRIGHT_SKIP_BROWSER_GC=1 npx --no-install playwright install chromium)
    ;;

  deps)
    DEPTH="${1:-2}"
    : > "$RUN/deps.list"
    if ! command -v codegraph >/dev/null 2>&1 || [ ! -d "$ROOT/.codegraph" ]; then
      echo "DEPS=skipped（codegraph 未安装或未建索引，只看改动文件本身）"
      exit 0
    fi
    [ -f "$RUN/changed.list" ] || { echo "DEPS=skipped（先跑 scope）"; exit 0; }
    awk -F'\t' '$1 == "A" || $1 == "M" { print $2 }' "$RUN/changed.list" > "$RUN/.front.tmp"
    awk -F'\t' '{ print $2 }' "$RUN/changed.list" > "$RUN/.seen.tmp"
    LEVEL=0
    while [ "$LEVEL" -lt "$DEPTH" ] && [ -s "$RUN/.front.tmp" ]; do
      : > "$RUN/.next.tmp"
      while IFS= read -r f; do
        LINE="$(cd "$ROOT" && codegraph node "$f" 2>/dev/null | sed -n '1p' || true)"
        case "$LINE" in
          *"used by "*)
            printf '%s\n' "${LINE#*: }" | tr ',' '\n' | sed 's/^ *//; s/ *$//' | while IFS= read -r d; do
              [ -n "$d" ] || continue
              grep -qxF "$d" "$RUN/.seen.tmp" && continue
              printf '%s\n' "$d" >> "$RUN/.seen.tmp"
              printf '%s\n' "$d" >> "$RUN/.next.tmp"
              printf '%s\n' "$d" >> "$RUN/deps.list"
            done
            ;;
        esac
      done < "$RUN/.front.tmp"
      mv "$RUN/.next.tmp" "$RUN/.front.tmp"
      LEVEL=$((LEVEL + 1))
    done
    rm -f "$RUN/.front.tmp" "$RUN/.seen.tmp" "$RUN/.next.tmp"
    echo "DEPS=$(wc -l < "$RUN/deps.list" | tr -d ' ')"
    echo "LIST=$RUN/deps.list"
    ;;

  rerun)
    profile_env
    export PLAYWRIGHT_SKIP_BROWSER_GC=1
    ensure_check_lib
    CC_START_CMD="$(start_cmd)"
    export CC_START_CMD
    TOTAL=0
    FAILED=0
    STRUCT=0
    if [ $# -gt 0 ]; then
      for M in "$@"; do
        M="${M//,/ }"
        for X in $M; do printf '%s\n' "$X"; done
      done | LC_ALL=C sort -u > "$RUN/.rerun.names.tmp"
    else
      find "$CC/test/check" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sed 's#.*/##' | LC_ALL=C sort > "$RUN/.rerun.names.tmp" || true
    fi
    while IFS= read -r NAME; do
      [ -n "$NAME" ] || continue
      TOTAL=$((TOTAL + 1))
      D="$CC/test/check/$NAME"
      EXPECTED=0
      if [ -f "$D/covers.list" ]; then EXPECTED="$(awk 'NF { c++ } END { print c + 0 }' "$D/covers.list")"; fi
      if [ "$EXPECTED" -eq 0 ]; then
        echo "=== $NAME MISSING"
        echo "INCOMPLETE $NAME 覆盖为空"
        echo "MISSING $NAME/modules"
        echo "RUNMOD $NAME MISSING total=- failed=- expected=0"
        FAILED=$((FAILED + 1))
        STRUCT=$((STRUCT + 1))
        continue
      fi
      if [ ! -f "$D/run.sh" ]; then
        echo "=== $NAME MISSING"
        echo "MISSING $NAME/run"
        echo "RUNMOD $NAME MISSING total=- failed=- expected=$EXPECTED"
        FAILED=$((FAILED + 1))
        STRUCT=$((STRUCT + 1))
        continue
      fi
      MISSING_SCRIPT=0
      while IFS="$TAB" read -r CID CFP CSCRIPT; do
        [ -n "$CID" ] || continue
        if [ -z "$CSCRIPT" ] || [ ! -f "$ROOT/$CSCRIPT" ]; then
          echo "MISSING $CID"
          MISSING_SCRIPT=1
        fi
      done < "$D/covers.list"
      if [ "$MISSING_SCRIPT" = 1 ]; then
        echo "=== $NAME INCOMPLETE"
        echo "INCOMPLETE $NAME 脚本缺失或未登记"
        echo "MISSING $NAME/incomplete"
        echo "RUNMOD $NAME INCOMPLETE total=- failed=- expected=$EXPECTED"
        FAILED=$((FAILED + 1))
        STRUCT=$((STRUCT + 1))
        continue
      fi
      rc=0
      OUT="$(cd "$ROOT" && bash "$D/run.sh" 2>&1)" || rc=$?
      LAST="$(printf '%s\n' "$OUT" | awk 'NF { line = $0 } END { print line }')"
      RT=""
      RF=""
      if [[ "$LAST" =~ ^TOTAL=([0-9]+)[[:space:]]+FAILED=([0-9]+)[[:space:]]*$ ]]; then
        RT="${BASH_REMATCH[1]}"
        RF="${BASH_REMATCH[2]}"
      fi
      FAILN="$(printf '%s\n' "$OUT" | grep -c '^FAIL ' || true)"
      REASON=""
      if [ -z "$RT" ]; then
        REASON="检测输出缺少 TOTAL"
      elif [ "$RT" -ne "$EXPECTED" ]; then
        REASON="实际检测 $RT 项，覆盖 $EXPECTED 项"
      elif [ "$rc" -eq 0 ]; then
        if [ "$RF" -ne 0 ] || [ "$FAILN" -ne 0 ]; then REASON="退出码 0 但存在失败"; fi
      elif [ "$rc" -eq 1 ]; then
        if [ "$RF" -le 0 ]; then REASON="退出码 1 但失败数为 0"
        elif [ "$FAILN" -ne "$RF" ]; then REASON="失败行 $FAILN 与 FAILED=$RF 不一致"; fi
      else
        REASON="异常退出码 $rc"
      fi
      if [ -z "$REASON" ]; then
        ANOM="$(printf '%s\n' "$OUT" \
          | { grep -E '^FAIL ' || true; } \
          | { grep -vE '^FAIL [^ ]+ 期望 ' || true; } \
          | { grep -E '超时（>|脚本不存在：|无法启动：|不认识的脚本类型|无法创建输出文件：|SyntaxError|ReferenceError|TypeError|RangeError|ERR_MODULE_NOT_FOUND|Cannot find module|Node\.js v|[[:space:]]at .*:[0-9]+:[0-9]+' || true; } \
          | head -n1 || true)"
        if [ -n "$ANOM" ]; then REASON="脚本故障或未运行"; fi
      fi
      if [ -n "$REASON" ]; then
        echo "=== $NAME INCOMPLETE"
        echo "INCOMPLETE $NAME $REASON"
        echo "MISSING $NAME/incomplete"
        printf '%s\n' "$OUT" | sed 's/^/OUT /'
        echo "RUNMOD $NAME INCOMPLETE total=${RT:--} failed=${RF:--} expected=$EXPECTED"
        FAILED=$((FAILED + 1))
        STRUCT=$((STRUCT + 1))
      elif [ "$rc" -eq 0 ]; then
        echo "=== $NAME PASS"
        printf '%s\n' "$OUT" | grep -E '^FLAKY ' || true
        echo "RUNMOD $NAME PASS total=$RT failed=$RF expected=$EXPECTED"
      else
        echo "=== $NAME FAIL"
        printf '%s\n' "$OUT"
        echo "RUNMOD $NAME FAIL total=$RT failed=$RF expected=$EXPECTED"
        FAILED=$((FAILED + 1))
      fi
    done < "$RUN/.rerun.names.tmp"
    rm -f "$RUN/.rerun.names.tmp"
    if [ "$TOTAL" -eq 0 ]; then
      echo "MISSING modules"
      echo "RERUN modules=0 failed=1"
      exit 2
    fi
    echo "RERUN modules=$TOTAL failed=$FAILED"
    if [ "$STRUCT" -gt 0 ]; then exit 2; fi
    if [ "$FAILED" -gt 0 ]; then exit 1; fi
    exit 0
    ;;

  redgreen)
    profile_env
    export PLAYWRIGHT_SKIP_BROWSER_GC=1
    BJ="$CC/.runtime/base.json"
    PARSED="$(node -e '
      try {
        const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
        const c = typeof j.commit === "string" ? j.commit.trim() : "";
        const a = Array.isArray(j.asserts) ? j.asserts.filter(x => typeof x === "string" && /^A-[A-Za-z0-9]+-[0-9]+$/.test(x)) : [];
        console.log(c);
        for (const x of [...new Set(a)]) console.log(x);
      } catch { console.log("") }' "$BJ")"
    COMMIT="$(printf '%s\n' "$PARSED" | sed -n '1p')"
    printf '%s\n' "$PARSED" | sed '1d' | { grep -v '^$' || true; } > "$RUN/.rg-asserts.tmp"
    if [ -z "$COMMIT" ] || [ "$COMMIT" = "null" ] || [ ! -s "$RUN/.rg-asserts.tmp" ]; then
      if ! node -e '
        const fs = require("fs");
        if (!fs.existsSync(process.argv[1])) process.exit(0);
        const s = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
        if (!s.taskId || !s.pendingApplied) process.exit(0);
        const b = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
        if (s.chain === "plan-debug" || (s.chain === "plan-feature" && (!Array.isArray(b.asserts) || b.asserts.length))) process.exit(1);' "$CC/.runtime/state.json" "$BJ" 2>/dev/null; then
        rm -f "$RUN/.rg-asserts.tmp"
        printf 'UNVERIFIED 缺少旧版本基线或可复现断言\nREDGREEN=unverified\n'
        exit 1
      fi
      rm -f "$RUN/.rg-asserts.tmp"
      echo "REDGREEN=skip"
      exit 0
    fi
    if ! in_git || ! git -C "$ROOT" cat-file -e "$COMMIT^{commit}" 2>/dev/null; then
      while IFS= read -r ID; do
        [ -n "$ID" ] && echo "UNVERIFIED $ID 基线提交不存在"
      done < "$RUN/.rg-asserts.tmp"
      rm -f "$RUN/.rg-asserts.tmp"
      echo "REDGREEN=unverified"
      exit 1
    fi
    LIMIT="${CC_CHECK_TIMEOUT:-60}"
    case "$LIMIT" in ''|*[!0-9]*|0) LIMIT=60 ;; esac
    ensure_check_lib
    CC_START_CMD="$(start_cmd)"
    export CC_START_CMD
    WT="$CC/.runtime/redgreen"
    RGW="$(mktemp -d "${TMPDIR:-/tmp}/cc-redgreen.XXXXXX")"
    mv "$RUN/.rg-asserts.tmp" "$RGW/asserts"
    APP=""
    APPWD=""
    rg_cleanup() {
      exec 2>/dev/null
      if [ -n "$APPWD" ]; then kill -TERM -"$APPWD" 2>/dev/null || true; fi
      if [ -n "$APP" ]; then
        group_stop "$APP"
        APP=""
      fi
      if [ -L "$WT/node_modules" ]; then rm -f "$WT/node_modules"; fi
      git -C "$ROOT" worktree remove --force "$WT" >/dev/null 2>&1 || true
      if [ -e "$WT" ] || [ -L "$WT" ]; then rm -rf -- "$WT"; fi
      git -C "$ROOT" worktree prune >/dev/null 2>&1 || true
      rm -rf "$RGW"
      return 0
    }
    trap 'rg_cleanup' EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
    trap 'exit 129' HUP
    set -m
    git -C "$ROOT" worktree remove --force "$WT" >/dev/null 2>&1 || true
    if [ -e "$WT" ] || [ -L "$WT" ]; then rm -rf -- "$WT"; fi
    git -C "$ROOT" worktree prune >/dev/null 2>&1 || true
    UP=0
    WT_OK=0
    OLD=""
    if git -C "$ROOT" worktree add --detach "$WT" "$COMMIT" >/dev/null 2>&1; then
      WT_OK=1
      if [ -d "$ROOT/node_modules" ] && [ ! -e "$WT/node_modules" ]; then ln -s "$ROOT/node_modules" "$WT/node_modules"; fi
      PORT_OLD="$(free_port)"
      OLD="http://localhost:$PORT_OLD"
      (cd "$WT" && PORT="$PORT_OLD" exec bash -c "$CC_START_CMD") < /dev/null > "$RGW/app.log" 2>&1 &
      APP=$!
      N_AS="$(wc -l < "$RGW/asserts" | tr -d ' ')"
      BUDGET=$(( LIMIT * (N_AS + 1) + 30 ))
      ( sleep "$BUDGET"; kill -TERM -"$APP"; sleep 2; kill -KILL -"$APP" ) > /dev/null 2>&1 &
      APPWD=$!
      END=$(( $(date +%s) + LIMIT ))
      while [ "$(date +%s)" -lt "$END" ]; do
        if ! kill -0 "$APP" 2>/dev/null; then break; fi
        if url_up "$OLD"; then
          UP=1
          break
        fi
        sleep 0.5
      done
    fi
    if [ "$WT_OK" != 1 ]; then
      while IFS= read -r ID; do
        [ -n "$ID" ] && echo "UNVERIFIED $ID 无法建立旧版本工作区"
      done < "$RGW/asserts"
      echo "REDGREEN=unverified"
      exit 1
    fi
    if [ "$UP" != 1 ]; then
      while IFS= read -r ID; do
        [ -n "$ID" ] && echo "UNVERIFIED $ID 旧版应用未启动"
      done < "$RGW/asserts"
      echo "REDGREEN=unverified"
      exit 1
    fi
    N_GREEN=0
    N_MISSING=0
    N_UNVERIFY=0
    while IFS= read -r ID; do
      [ -n "$ID" ] || continue
      SCRIPT="$(script_of "$ID")"
      if [ -z "$SCRIPT" ]; then
        echo "MISSING $ID"
        N_MISSING=$((N_MISSING + 1))
        continue
      fi
      crc=0
      run_limited "$SCRIPT" "$LIMIT" "$RGW" "CC_BASE_URL=$OLD" "CC_APP_DIR=$WT" "CC_VERIFY_RED=1" || crc=$?
      if [ "$crc" -eq 0 ]; then
        N_GREEN=$((N_GREEN + 1))
        echo "GREEN $ID"
      elif [ "$crc" -eq 124 ]; then
        echo "UNVERIFIED $ID 断言脚本超时"
        N_UNVERIFY=$((N_UNVERIFY + 1))
      elif [ "$crc" -eq 42 ] && grep -q '^期望 ' "$RGW/out"; then
        echo "RED $ID"
      else
        echo "UNVERIFIED $ID 脚本故障"
        N_UNVERIFY=$((N_UNVERIFY + 1))
      fi
    done < "$RGW/asserts"
    if [ "$N_GREEN" -gt 0 ]; then
      echo "REDGREEN=green $N_GREEN"
      exit 1
    fi
    if [ "$N_UNVERIFY" -gt 0 ]; then
      echo "REDGREEN=unverified"
      exit 1
    fi
    if [ "$N_MISSING" -gt 0 ]; then
      echo "REDGREEN=missing $N_MISSING"
      exit 1
    fi
    echo "REDGREEN=ok"
    exit 0
    ;;

  pass)
    build_manifest
    FP="$(fingerprint_now)"
    cp "$RUN/manifest.now" "$RUN/baseline.manifest"
    state_write "符合" "$FP" "${1:-}"
    echo "STATE=符合"
    echo "FINGERPRINT=$FP"
    ;;

  fail)
    N="${1:-}"
    case "$N" in ''|*[!0-9]*) echo "用法: check-scope.sh fail <不符合项数> [说明]"; exit 64 ;; esac
    build_manifest
    FP="$(fingerprint_now)"
    state_write "不符合($N)" "$FP" "${2:-}"
    echo "STATE=不符合($N)"
    echo "FINGERPRINT=$FP"
    ;;

  verify|verify-manifest)
    RES="$(state_get result)"
    if [ -z "$RES" ]; then
      echo "检测：未检测"
      exit 1
    fi
    build_manifest
    FP="$(fingerprint_now)"
    if [ "$FP" != "$(state_get fingerprint)" ]; then
      echo "检测：过期（检测之后代码或需求又变了）"
      exit 3
    fi
    if [ "$RES" = 符合 ] && [ "$SUB" = verify ]; then
      if ! node "$HERE/spec.mjs" gate-proof delivery > /dev/null; then
        echo '检测：过期（当前任务与实测证据不一致）'
        exit 3
      fi
    fi
    case "$RES" in
      符合) echo "检测：符合 · 范围：$(state_get scope) · 指纹：$FP · $(state_get date)"; exit 0 ;;
      *) echo "检测：$RES"; exit 2 ;;
    esac
    ;;

  gate)
    gate_main "$@"
    ;;

  stop)
    app_stop
    exit 0
    ;;

  finish)
    finish_main "$@"
    ;;

  *)
    echo "用法: bash check-scope.sh scope | assertions | covers [清单] | covers-write <模块码> <断言号> <脚本> | register [模块码...] | redgreen | browser | install-browser | deps [深度] | rerun [模块码...] | gate [--stage prepare|run] [--chain 链路] [模块码...] | finish pass|fail [--scope 范围] [--note 结果] [--modules \"A B\"] | stop | pass [范围] | fail <n> [说明] | verify"
    exit 64
    ;;
esac
