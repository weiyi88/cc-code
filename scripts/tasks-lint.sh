#!/usr/bin/env bash
# cc-code Plugin - tasks.md 体检（零 LLM，只读）
# 用法: bash tasks-lint.sh [<active 目录或 tasks.md 路径>]   缺省 <cwd>/.cc-code/active/tasks.md
# 数据契约（1.23.0 单一任务表）：
#   tasks.md     | 任务号 | 功能 | 模块 | 内容 | 覆盖断言 | 状态 |
#                功能 ∈ MVP | F-n | 改版：<范围>；模块 = 模块码或「公共」；状态 ∈ 待做|进行中|完成|挂起
#   project.md   模块归属表（节标题含「模块归属」）| 模块码 | 模块 | 只准写（目录/文件/glob） | 依赖模块 |
#                「公共」= 共享文件模块，依赖必须为空；依赖模块列填模块码列表
#   prd.md       模块清单 | 模块码 | 模块 | 优先级 | 依赖模块 | 状态 |
# 检查五条（与模板写入纪律一致）：
#   ① 每个任务的「模块」必须在 prd.md 模块清单模块码集合 ∪ {公共} 里
#   ② 归属表「只准写」路径两两不重叠（最长前缀相交即重叠；「公共」的路径也参与比较）；
#      依赖模块必须是存在的模块码且不成环；「公共」依赖必须为空
#   ③ 任务号唯一不重复；同一模块码内序号不重复（存量 T1..Tn 视作模块码未知的合法存量，只查唯一性）
#   ④ 状态列 ∈ 待做|进行中|完成|挂起
#   ⑤ 每条断言（展开 ~ 区间，如 A-LG-1~A-LG-3）只归一个模块的任务
# 含 [ ] 的行视为模板占位，跳过并计入警告。
# 输出: 每个问题一行 `ERROR [<键>] <说明>`（全局问题的键为 *）；末行 `LINT=ok|fail errors=N warnings=M modules=L tasks=T`
# 退出码: 0 合规 / 1 不合规 / 2 找不到 tasks.md
# 脚本只读文件，不改任何内容；不判断需求是否合理（那是 architect 的事）。
set -euo pipefail

FILE="${1:-$(pwd)/.cc-code/active/tasks.md}"
[ -d "$FILE" ] && FILE="$FILE/tasks.md"
if [ ! -f "$FILE" ]; then
  echo "LINT=none（没有 ${FILE}）"
  exit 2
fi
DIR="$(cd "$(dirname "$FILE")" && pwd)"
PROJECT="$DIR/project.md"
PRD="$DIR/prd.md"
if [ ! -f "$FILE" ]; then
  echo "LINT=none（没有 ${FILE}）"
  exit 2
fi
[ -f "$PROJECT" ] || PROJECT=/dev/null
[ -f "$PRD" ] || PRD=/dev/null

export LC_ALL=C
RESULT="$(awk -v TFILE="$FILE" -v PFILE="$PROJECT" -v DFILE="$PRD" '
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
function err(k, m) { print "ERROR [" k "] " m; errors++ }
function putassert(id, mod,   k) {
  k = id
  if ((k in aowner) && aowner[k] != mod) err(mod, "断言 " id " 同时归入模块「" aowner[k] "」和「" mod "」")
  aowner[k] = mod
}
function addassert(tok, mod,   a, b, pre, n1, n2, i) {
  gsub(/`/, "", tok); tok = trim(tok)
  if (nodash(tok) || tok == "" || tok !~ /^[A-Za-z][A-Za-z0-9-]*[0-9]/) return
  if (index(tok, "~") > 0) {
    split(tok, rg, "~"); a = trim(rg[1]); b = trim(rg[2])
    if (match(a, /[0-9]+$/)) {
      pre = substr(a, 1, RSTART - 1); n1 = substr(a, RSTART) + 0
      if (b ~ /^[0-9]+$/) n2 = b + 0
      else if (match(b, /[0-9]+$/)) n2 = substr(b, RSTART) + 0
      else n2 = n1
      for (i = n1; i <= n2 && i - n1 < 500; i++) putassert(pre i, mod)
      return
    }
  }
  putassert(tok, mod)
}
FNR == 1 { mode = "" }
$0 !~ /^[ \t]*\|/ { mode = ""; next }
{
  n = split($0, c, "|")
  for (i = 1; i <= n; i++) c[i] = trim(c[i])
  if (c[2] ~ /^:?-+:?$/) next
}
FILENAME == TFILE {
  if (c[2] == "任务号") { mode = "task"; next }
  if (mode != "task") next
  if ($0 ~ /\[[^]]*\]/) { warnings++; next }
  tid = c[2]; tmod = c[4]; tstat = c[7]
  if (tid == "") { err("*", "任务行缺任务号"); next }
  ntask++
  if (tid in taskseen) err(tid, "任务号重复：" tid)
  taskseen[tid] = 1
  if (match(tid, /^T-[^-]+-[0-9]+$/)) {
    m = tid; sub(/^T-/, "", m); sub(/-[0-9]+$/, "", m)
    s = tid; sub(/^.*-/, "", s)
    sk = m SUBSEP s
    if (sk in serseen) err(tid, "模块「" m "」序号 " s " 重复（" serseen[sk] " 与 " tid "）")
    serseen[sk] = tid
  }
  if (!(tmod in prdcode) && tmod != "公共") err(tid, "模块「" tmod "」不在 prd.md 模块清单里")
  if (tstat != "待做" && tstat != "进行中" && tstat != "完成" && tstat != "挂起") err(tid, "状态非法：「" tstat "」（只许 待做|进行中|完成|挂起）")
  nt = splitlist(c[6], toks)
  for (i = 1; i <= nt; i++) addassert(toks[i], tmod)
  next
}
FILENAME == PFILE {
  if (c[2] == "模块码" && c[4] ~ /^只准写/) { mode = "own"; ownfound = 1; next }
  if (mode != "own") next
  if ($0 ~ /\[[^]]*\]/) { warnings++; next }
  code = c[2]
  if (code == "") { err("*", "模块归属表某行缺模块码"); next }
  nmod++
  if (code in modseen) err(code, "模块归属表模块码重复：" code)
  modseen[code] = 1; mlist[nmod] = code
  np = splitlist(c[4], toks)
  for (i = 1; i <= np; i++) { p = normpath(toks[i]); if (p == "") continue; npn[code]++; mpath[code, npn[code]] = p }
  nd = splitlist(c[5], toks)
  for (i = 1; i <= nd; i++) { d = trim(toks[i]); if (nodash(d) || d == "") continue; ndn[code]++; mdep[code, ndn[code]] = d }
  if (code == "公共" && ndn[code] > 0) err("公共", "「公共」是共享文件模块，依赖必须为空")
  next
}
FILENAME == DFILE {
  if (c[2] == "模块码" && c[4] == "优先级") { mode = "mods"; prdfound = 1; next }
  if (mode != "mods") next
  if ($0 ~ /\[[^]]*\]/) { warnings++; next }
  if (c[2] != "") prdcode[c[2]] = 1
  next
}
END {
  if (!ownfound) err("*", "project.md 没有「模块归属」表（表头 | 模块码 | 模块 | 只准写… | 依赖模块 |）")
  if (!prdfound) err("*", "prd.md 没有「模块清单」表（表头 | 模块码 | 模块 | 优先级 | 依赖模块 | 状态 |）")
  for (a = 1; a <= nmod; a++) for (b = a + 1; b <= nmod; b++) {
    ca = mlist[a]; cb = mlist[b]
    for (x = 1; x <= npn[ca]; x++) for (y = 1; y <= npn[cb]; y++) {
      p = mpath[ca, x]; q = mpath[cb, y]
      if (p == q || index(p, q "/") == 1 || index(q, p "/") == 1)
        err(ca, "与模块「" cb "」只准写路径重叠：" p " ⟷ " q)
    }
  }
  for (a = 1; a <= nmod; a++) {
    ca = mlist[a]
    for (x = 1; x <= ndn[ca]; x++) if (!(mdep[ca, x] in modseen)) err(ca, "依赖不存在的模块码「" mdep[ca, x] "」")
    alive[ca] = 1
  }
  changed = 1
  while (changed) {
    changed = 0
    for (ca in alive) {
      ok = 1
      for (x = 1; x <= ndn[ca]; x++) if (mdep[ca, x] in alive) ok = 0
      if (ok) { delete alive[ca]; changed = 1 }
    }
  }
  for (ca in alive) err(ca, "模块依赖成环")
  printf "LINT=%s errors=%d warnings=%d modules=%d tasks=%d\n", (errors == 0 ? "ok" : "fail"), errors, warnings, nmod, ntask
}
' "$PRD" "$PROJECT" "$FILE")"

printf '%s\n' "$RESULT"
case "$RESULT" in
  *"LINT=ok"*) exit 0 ;;
  *"LINT=none"*) exit 2 ;;
  *) exit 1 ;;
esac
