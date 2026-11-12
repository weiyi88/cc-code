#!/usr/bin/env bash
# cc-code Plugin - tasks.md 调度与归属（零 LLM）
# 数据契约（1.23.0 单一任务表）：
#   tasks.md   | 任务号 | 功能 | 模块 | 内容 | 覆盖断言 | 状态 |   功能 ∈ MVP | F-n | 改版：<范围>；状态 ∈ 待做|进行中|完成|挂起
#              头部一行 `* **并发上限：** 3`（数字可变，缺省 3）
#   project.md 模块归属表 | 模块码 | 模块 | 只准写（目录/文件/glob） | 依赖模块 |（「公共」= 共享文件模块，依赖为空）
# 用法:
#   bash tasks-plan.sh plan <选择器> [--file <tasks.md>]
#       选择器 = MVP | F-<n> | 改版 | 改版：<范围>（「改版」按前缀匹配所有改版行）
#       过滤 tasks.md 功能列 → 各模块任务；读 project.md 归属表得依赖 → 按归属表序输出（每行一个事实，主控照抄）：
#         MODULE <模块码> | DEPS <模块码,…|-> | WRITE <路径,…|-> | ASSERT <断言,…|-> | TASKS <T…|-> | STATUS <待做|进行中|完成|挂起>
#         末行 PLAN=ok selector=<选择器> modules=N ready=M concurrency=<上限>
#       STATUS 按该模块本选择器任务聚合：全完成=完成；有进行中=进行中；只有挂起=挂起；否则=待做
#       ready = 依赖已全部完成（按该依赖模块 tasks.md 全部任务判定；无任务视同完成）且自身状态 ≠ 完成的模块数，
#       供主控直接喂 Workflow args.modules；--done 参数已删除（状态列自带进度）
#       无该选择器任务 → PLAN=none … exit 2；体检不过（与本选择器相关）→ PLAN=invalid + ERROR 行 exit 1
#   bash tasks-plan.sh owners <changed.list> [--file <tasks.md>]
#       改读 project.md 模块归属表按最长前缀归属（不再用它管模块；断言展示取 tasks.md 各模块覆盖断言）：
#       入参两用：changed.list 行「状态<TAB>路径」(A/M/D/S)，或纯文件清单每行一个路径（无制表符即视作 M）——
#       plan-debug 诊断阶段用后者（影响面文件清单），check-fix 用前者（本次 git 改动）。
#         SHARD <模块码> | ASSERT <断言,…|-> | FILES <f1,f2>
#         UNOWNED <文件>              不属于任何模块
#         ESCALATE <模块码,…>         改到「公共」路径 → 升级为全部依赖公共的模块（即除公共外的全部模块）
#         末行 OWNERS=ok shards=N unowned=N escalate=<0|1>
#   bash tasks-plan.sh done <任务号...> [--file <tasks.md>]
#       把 tasks.md 对应行状态列改成「完成」（原地改，只动该列）；任务号不存在 → 报错 exit 1
#   bash tasks-plan.sh archive [--file <tasks.md>]
#       状态=完成的整行原文追加进 backup/retired/tasks.md（无则建）后从 tasks.md 删除；输出 ARCHIVE=ok moved=N
# 退出码: 0 ok / 1 invalid 或任务号不存在 / 2 none / 3 用法错误 / 4 找不到 tasks.md
# 体检规则唯一出处 = tasks-lint.sh；plan 先调它，只把与本选择器相关的 ERROR 当 invalid。
set -euo pipefail
export LC_ALL=C

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUB="${1:-}"
[ $# -gt 0 ] && shift

FILE="$(pwd)/.cc-code/active/tasks.md"
ARG1=""
EXTRA=""
while [ $# -gt 0 ]; do
  case "$1" in
    --file) FILE="${2:-}"; shift 2 ;;
    *) if [ -z "$ARG1" ]; then ARG1="$1"; else EXTRA="$EXTRA$1"$'\n'; fi; shift ;;
  esac
done
[ -d "$FILE" ] && FILE="$FILE/tasks.md"
if [ ! -f "$FILE" ]; then
  echo "PLAN=none（没有 ${FILE}）"
  exit 4
fi
DIR="$(cd "$(dirname "$FILE")" && pwd)"
PROJECT="$DIR/project.md"
[ -f "$PROJECT" ] || PROJECT=/dev/null

# 1.29.0：读取前自补建场域档案快照——按内容比对，变了才重建；失败按缺省值继续（⛔ 不阻断）
CC_DIR="$(dirname "$DIR")"
PROJECT_ROOT="$(dirname "$CC_DIR")"
PLUGIN_ROOT="$(cd "$HERE/.." && pwd)"
PROFILE_ENV="$CC_DIR/.runtime/profile.env"
if command -v node >/dev/null 2>&1; then
  node "$PLUGIN_ROOT/scripts/profile-merge.mjs" "$PROJECT_ROOT" --ensure >/dev/null 2>&1 || true
fi

# 1.26.0：并发上限优先读场域档案快照（profile.env）；缺失时退回 tasks.md 头部一行
CONC=""
if [ -f "$PROFILE_ENV" ]; then
  # shellcheck disable=SC1090
  . "$PROFILE_ENV" 2>/dev/null || true
  CONC="${CC_CODE_CONCURRENCY:-}"
fi

PARSE='
function trim(s) { gsub(/^[ \t]+|[ \t]+$/, "", s); return s }
function nodash(s) { return (s == "" || s == "—" || s == "-" || s == "--" || s == "–") }
function normpath(p,   i) {
  gsub(/`/, "", p); p = trim(p)
  sub(/^\.\//, "", p)
  i = index(p, "*"); if (i > 0) p = substr(p, 1, i - 1)
  sub(/\/+$/, "", p)
  return p
}
function splitlist(s, arr,   t) { t = s; gsub(/、|，|;|；/, ",", t); return split(t, arr, ",") }
function readtables(   line, n, i, c, mode, np, nd, toks, p, d, tid, tok) {
  mode = ""
  while ((getline line < FILE) > 0) {
    if (line !~ /^[ \t]*\|/) { mode = ""; continue }
    n = split(line, c, "|"); for (i = 1; i <= n; i++) c[i] = trim(c[i])
    if (c[2] ~ /^:?-+:?$/) continue
    if (c[2] == "任务号") { mode = "task"; continue }
    if (mode != "task") continue
    if (line ~ /\[[^]]*\]/) continue
    tid = c[2]; if (tid == "") continue
    ntask++
    tfeat[tid] = c[3]; tmod[tid] = c[4]; tstat[tid] = c[7]
    nt = splitlist(c[6], toks)
    for (i = 1; i <= nt; i++) {
      tok = toks[i]; gsub(/`/, "", tok); tok = trim(tok)
      if (nodash(tok) || tok == "") continue
      if (tassseen[tid SUBSEP tok] != 1) { tass[tid] = tass[tid] (tass[tid] == "" ? "" : ",") tok; tassseen[tid SUBSEP tok] = 1 }
      if (massseen[c[4] SUBSEP tok] != 1) { massall[c[4]] = massall[c[4]] (massall[c[4]] == "" ? "" : ",") tok; massseen[c[4] SUBSEP tok] = 1 }
    }
  }
  close(FILE)
  mode = ""
  while ((getline line < PROJ) > 0) {
    if (line !~ /^[ \t]*\|/) { mode = ""; continue }
    n = split(line, c, "|"); for (i = 1; i <= n; i++) c[i] = trim(c[i])
    if (c[2] ~ /^:?-+:?$/) continue
    if (c[2] == "模块码" && c[4] ~ /^只准写/) { mode = "own"; continue }
    if (mode != "own") continue
    if (line ~ /\[[^]]*\]/) continue
    code = c[2]; if (code == "") continue
    if (!(code in ownseen)) { nown++; ownlist[nown] = code; ownseen[code] = 1 }
    np = splitlist(c[4], toks)
    for (i = 1; i <= np; i++) {
      p = normpath(toks[i]); if (p == "") continue
      q = toks[i]; gsub(/`/, "", q); mwrite[code] = mwrite[code] (mwrite[code] == "" ? "" : ",") trim(q)
      mpath[code, ++mpn[code]] = p
    }
    nd = splitlist(c[5], toks)
    for (i = 1; i <= nd; i++) {
      d = trim(toks[i]); if (nodash(d) || d == "") continue
      mdep[code, ++mdn[code]] = d
      mdeptxt[code] = mdeptxt[code] (mdeptxt[code] == "" ? "" : ",") d
    }
  }
  close(PROJ)
}
'

case "$SUB" in
  concurrency)
    printf 'concurrency=%s\n' "${CONC:-3}"
    exit 0
    ;;
  plan)
    SEL="$ARG1"
    [ -n "$SEL" ] || { echo "用法: tasks-plan.sh plan <选择器> [--file <tasks.md>]"; exit 3; }
    LINT_OUT="$(bash "$HERE/tasks-lint.sh" "$FILE" 2>&1 || true)"
    LINT_OUT="$LINT_OUT" awk -v FILE="$FILE" -v PROJ="$PROJECT" -v SEL="$SEL" -v CONV="$CONC" '
    '"$PARSE"'
    function featmatch(f) {
      if (SEL == "MVP") return (f == "MVP")
      if (SEL ~ /^F-[0-9]+$/) return (f == SEL)
      if (SEL == "改版") return (index(f, "改版") == 1)
      if (index(SEL, "改版") == 1) return (f == SEL)
      return 0
    }
    BEGIN {
      FS = "|"
      conc = 3
      if (CONV != "") conc = CONV + 0
      else while ((getline line < FILE) > 0) if (match(line, /并发上限[^0-9]*[0-9]+/)) { t = substr(line, RSTART, RLENGTH); match(t, /[0-9]+/); conc = substr(t, RSTART, RLENGTH) + 0; break }
      close(FILE)
      readtables()
      nm = 0
      for (i = 1; i <= nown; i++) {
        code = ownlist[i]; m = 0
        for (tid in tmod) if (tmod[tid] == code && featmatch(tfeat[tid])) {
          m++; mtask[code] = mtask[code] (mtask[code] == "" ? "" : ",") tid; sid[tid] = 1
          nt = split(tass[tid], at, ",")
          for (y = 1; y <= nt; y++) if (at[y] != "" && massseen2[code SUBSEP at[y]] != 1) { mass[code] = mass[code] (mass[code] == "" ? "" : ",") at[y]; massseen2[code SUBSEP at[y]] = 1 }
        }
        if (m > 0) { nm++; selm[nm] = code }
      }
      nerr = 0; nlines = split(ENVIRON["LINT_OUT"], ll, "\n")
      for (i = 1; i <= nlines; i++) if (ll[i] ~ /^ERROR \[/) {
        k = ll[i]; sub(/^ERROR \[/, "", k); sub(/\].*$/, "", k)
        rel = (k == "*")
        for (j = 1; j <= nm && !rel; j++) if (k == selm[j]) rel = 1
        if (!rel && k in sid) rel = 1
        if (rel) errs[++nerr] = ll[i]
      }
      if (nerr > 0) {
        print "PLAN=invalid"
        print "SELECTOR=" SEL
        for (i = 1; i <= nerr; i++) print errs[i]
        exit 1
      }
      if (nm == 0) { printf "PLAN=none selector=%s modules=0 ready=0 concurrency=%d\n", SEL, conc; exit 2 }
      for (i = 1; i <= nm; i++) {
        code = selm[i]
        done = 1; doing = 0; hold = 0; todo = 0
        nt = split(mtask[code], tl, ",")
        for (y = 1; y <= nt; y++) {
          s = tstat[tl[y]]
          if (s != "完成") done = 0
          if (s == "进行中") doing = 1
          if (s == "挂起") hold = 1
          if (s == "待做") todo = 1
        }
        st = "待做"
        if (done) st = "完成"
        else if (doing) st = "进行中"
        else if (hold && !todo) st = "挂起"
        mstatus[code] = st
      }
      for (i = 1; i <= nown; i++) {
        code = ownlist[i]; any = 0; complete = 1
        for (tid in tmod) if (tmod[tid] == code) { any = 1; if (tstat[tid] != "完成") complete = 0 }
        gdone[code] = (any ? complete : 1)
      }
      ready = 0
      for (i = 1; i <= nm; i++) {
        code = selm[i]
        if (mstatus[code] == "完成") continue
        ok = 1
        for (x = 1; x <= mdn[code]; x++) if (!gdone[mdep[code, x]]) ok = 0
        if (ok) ready++
      }
      for (i = 1; i <= nm; i++) {
        code = selm[i]
        printf "MODULE %s | DEPS %s | WRITE %s | ASSERT %s | TASKS %s | STATUS %s\n", code, (mdeptxt[code] == "" ? "-" : mdeptxt[code]), (mwrite[code] == "" ? "-" : mwrite[code]), (mass[code] == "" ? "-" : mass[code]), (mtask[code] == "" ? "-" : mtask[code]), mstatus[code]
      }
      printf "PLAN=ok selector=%s modules=%d ready=%d concurrency=%d\n", SEL, nm, ready, conc
      exit 0
    }
    ' </dev/null
    ;;

  owners)
    CL="$ARG1"
    [ -n "$CL" ] || { echo "用法: tasks-plan.sh owners <文件清单|changed.list> [--file <tasks.md>]"; exit 3; }
    [ -f "$CL" ] || { echo "ERROR 找不到清单：$CL"; exit 3; }
    awk -v FILE="$FILE" -v PROJ="$PROJECT" -v CL="$CL" '
    '"$PARSE"'
    BEGIN {
      FS = "|"
      readtables()
      nu = 0; nsh = 0; esc = 0
      while ((getline line < CL) > 0) {
        n = split(line, f, "\t"); st = f[1]; path = f[2]
        if (n < 2) { st = "M"; path = line }
        if (st == "S" || path == "" || path ~ /^\.cc-code\//) continue
        bestlen = -1; bestcode = ""
        for (i = 1; i <= nown; i++) {
          code = ownlist[i]
          for (x = 1; x <= mpn[code]; x++) {
            p = mpath[code, x]
            if (path == p || index(path, p "/") == 1) {
              if (length(p) > bestlen) { bestlen = length(p); bestcode = code }
            }
          }
        }
        if (bestcode == "") { unowned[++nu] = path; continue }
        if (!(bestcode in shardseen)) { nsh++; shardlist[nsh] = bestcode; shardseen[bestcode] = 1 }
        shardfiles[bestcode] = shardfiles[bestcode] (shardfiles[bestcode] == "" ? "" : ",") path
        if (bestcode == "公共") esc = 1
      }
      for (i = 1; i <= nsh; i++) {
        code = shardlist[i]
        printf "SHARD %s | ASSERT %s | FILES %s\n", code, (massall[code] == "" ? "-" : massall[code]), shardfiles[code]
      }
      for (i = 1; i <= nu; i++) print "UNOWNED " unowned[i]
      if (esc) {
        list = ""
        for (i = 1; i <= nown; i++) { code = ownlist[i]; if (code != "公共") list = list (list == "" ? "" : ",") code }
        if (list != "") print "ESCALATE " list
      }
      printf "OWNERS=ok shards=%d unowned=%d escalate=%d\n", nsh, nu, (esc ? 1 : 0)
      exit 0
    }
    ' </dev/null
    ;;

  done)
    IDS="$ARG1"$'\n'"$EXTRA"
    [ -n "$(printf '%s' "$IDS" | tr -d '[:space:]')" ] || { echo "用法: tasks-plan.sh done <任务号...>"; exit 3; }
    TMP="$FILE.tmp.$$"
    IDS="$IDS" awk -v FILE="$FILE" -v OUT="$TMP" '
    function trim(s) { gsub(/^[ \t]+|[ \t]+$/, "", s); return s }
    BEGIN {
      FS = "|"; mode = ""
      n = split(ENVIRON["IDS"], w0, "\n")
      for (i = 1; i <= n; i++) { w = trim(w0[i]); if (w != "") wantid[w] = 1 }
      while ((getline line < FILE) > 0) {
        if (line !~ /^[ \t]*\|/) { mode = ""; print line > OUT; continue }
        m = split(line, c, "|")
        h = c[2]; gsub(/^[ \t]+|[ \t]+$/, "", h)
        if (h ~ /^:?-+:?$/ || h == "任务号") { mode = "task"; print line > OUT; continue }
        if (mode != "task" || line ~ /\[[^]]*\]/) { print line > OUT; continue }
        tid = h
        if (tid in wantid) {
          if (m < 8) { print line > OUT; next }
          c[7] = " 完成 "
          out = ""
          for (i = 1; i <= m; i++) out = out (i > 1 ? "|" : "") c[i]
          print out > OUT
          wantid[tid] = 2
        } else print line > OUT
      }
      close(FILE)
      miss = 0
      for (w in wantid) if (wantid[w] == 1) { print "ERROR 任务号不存在：" w; miss = 1 }
      if (miss) { exit 9 }
    }
    ' && mv "$TMP" "$FILE" || { rm -f "$TMP"; exit 1; }
    exit 0
    ;;

  archive)
    TMP="$FILE.tmp.$$"
    RET="$(dirname "$DIR")/backup/retired/tasks.md"
    mkdir -p "$(dirname "$RET")"
    MOVED="$(awk -v FILE="$FILE" -v RET="$RET" -v OUT="$TMP" '
    function trim(s) { gsub(/^[ \t]+|[ \t]+$/, "", s); return s }
    BEGIN {
      FS = "|"; mode = ""; moved = 0
      while ((getline line < FILE) > 0) {
        keep = 1
        if (line !~ /^[ \t]*\|/) { mode = "" }
        else {
          m = split(line, c, "|"); for (i = 1; i <= m; i++) c[i] = trim(c[i])
          if (c[2] ~ /^:?-+:?$/ || c[2] == "任务号") mode = "task"
          else if (mode == "task" && line !~ /\[[^]]*\]/ && c[7] == "完成") { keep = 0; print line >> RET; moved++ }
        }
        if (keep) print line > OUT
      }
      close(FILE)
      printf "%d\n", moved
    }
    ')"
    mv "$TMP" "$FILE"
    echo "ARCHIVE=ok moved=$MOVED"
    exit 0
    ;;

  *)
    echo "用法: tasks-plan.sh plan <选择器> | owners <changed.list> | done <任务号...> | archive"
    exit 3
    ;;
esac
