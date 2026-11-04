#!/usr/bin/env bash
# cc-code Plugin - tasks.md 体检（零 LLM，只读）
# 用法: bash tasks-lint.sh [tasks.md 路径]   缺省 <cwd>/.cc-code/active/tasks.md
# 检查（与 templates/tasks.md 五条铁律一致）：
#   ① 同一阶段内各泳道「只准写」两两不重叠（路径前缀相交即重叠；含中文的文字描述不参与比较，只计警告）
#   ② 泳道依赖只指向本阶段已有泳道，且不成环
#   ③ 每条断言只归一条泳道；泳道断言须落在本阶段「覆盖断言」内；阶段断言须有泳道认领（仅阶段表有该阶段时检查）
#   ④ 任务号唯一；任务的泳道必须在本阶段泳道表里存在；依赖任务存在且不成环
# 含 [ ] 的行视为模板占位，跳过并计入警告。
# 输出: 每个问题一行 `ERROR [<阶段/增量>] <说明>`（全局问题的方括号里是 *）；末行 `LINT=ok|fail errors=N warnings=M lanes=L tasks=T`
# 退出码: 0 合规 / 1 不合规 / 2 找不到 tasks.md
# 脚本只读文件，不改任何内容；不判断需求是否合理（那是 architect 的事）。
set -euo pipefail

FILE="${1:-$(pwd)/.cc-code/active/tasks.md}"
if [ ! -f "$FILE" ]; then
  echo "LINT=none（没有 ${FILE}）"
  exit 2
fi

export LC_ALL=C
RESULT="$(awk '
function trim(s) { gsub(/^[ \t]+|[ \t]+$/, "", s); return s }
function nodash(s) { return (s == "" || s == "—" || s == "-" || s == "--" || s == "–") }
function err(k, m) { print "ERROR [" k "] " m; errors++ }
function normpath(p,   i) {
  gsub(/`/, "", p); p = trim(p)
  sub(/^\.\//, "", p)
  i = index(p, "*"); if (i > 0) p = substr(p, 1, i - 1)
  sub(/\/+$/, "", p)
  return p
}
function hasnonascii(s) { return match(s, /[^ -~]/) > 0 }
function addassert(key, tok, lane,   a, b, pre, n1, n2, i, id) {
  gsub(/`/, "", tok); tok = trim(tok)
  if (nodash(tok) || tok == "" || tok !~ /^[A-Za-z][A-Za-z0-9-]*[0-9]/) return
  if (index(tok, "~") > 0) {
    split(tok, rg, "~"); a = trim(rg[1]); b = trim(rg[2])
    if (match(a, /[0-9]+$/)) {
      pre = substr(a, 1, RSTART - 1); n1 = substr(a, RSTART) + 0
      if (b ~ /^[0-9]+$/) n2 = b + 0
      else if (match(b, /[0-9]+$/)) n2 = substr(b, RSTART) + 0
      else n2 = n1
      for (i = n1; i <= n2 && i - n1 < 500; i++) putassert(key, pre i, lane)
      return
    }
  }
  putassert(key, tok, lane)
}
function putassert(key, id, lane,   k) {
  k = key SUBSEP id
  if ((k in owner) && owner[k] != lane) err(key, "断言 " id " 同时归入泳道「" owner[k] "」和「" lane "」")
  owner[k] = lane
  laneass[key SUBSEP lane] = 1
}
function addphase(key, tok,   a, b, pre, n1, n2, i) {
  gsub(/`/, "", tok); tok = trim(tok)
  if (nodash(tok) || tok == "" || tok !~ /^[A-Za-z][A-Za-z0-9-]*[0-9]/) return
  if (index(tok, "~") > 0) {
    split(tok, rg, "~"); a = trim(rg[1]); b = trim(rg[2])
    if (match(a, /[0-9]+$/)) {
      pre = substr(a, 1, RSTART - 1); n1 = substr(a, RSTART) + 0
      if (b ~ /^[0-9]+$/) n2 = b + 0
      else if (match(b, /[0-9]+$/)) n2 = substr(b, RSTART) + 0
      else n2 = n1
      for (i = n1; i <= n2 && i - n1 < 500; i++) phaseass[key SUBSEP pre i] = 1
      return
    }
  }
  phaseass[key SUBSEP tok] = 1
}
function splitlist(s, arr,   t, n) {
  t = s; gsub(/、|，|;|；/, ",", t)
  return split(t, arr, ",")
}
BEGIN { FS = "|"; errors = 0; warnings = 0; lanes = 0; tasks = 0; mode = "" }
/^[^|]/ { if ($0 !~ /^[ \t]*$/) mode = "" }
/^[ \t]*\|/ {
  n = split($0, c, "|")
  for (i = 1; i <= n; i++) c[i] = trim(c[i])
  h1 = c[2]; h2 = c[3]
  if (h1 ~ /^:?-+:?$/) next
  if (h1 == "阶段" && h2 ~ /^目标/) { mode = "phase"; next }
  if (h1 ~ /^阶段 \/ 增量/ && h2 == "泳道") { mode = "lane"; next }
  if (h1 == "任务号") { mode = "task"; next }
  if (mode == "") next
  if ($0 ~ /\[[^]]*\]/) { warnings++; next }
  split(h1, kk, " "); key = kk[1]
  if (mode == "phase") {
    pk[key] = 1
    nt = splitlist(c[4], toks); for (i = 1; i <= nt; i++) addphase(key, toks[i])
    next
  }
  if (mode == "lane") {
    lane = c[3]; lk = key SUBSEP lane; lanes++
    if (lk in laneseen) err(key, "泳道重复：" lane)
    laneseen[lk] = 1; keyslanes[key] = keyslanes[key] SUBSEP lane
    nt = splitlist(c[4], toks); for (i = 1; i <= nt; i++) addassert(key, toks[i], lane)
    np = splitlist(c[5], toks)
    for (i = 1; i <= np; i++) {
      p = normpath(toks[i]); if (p == "") continue
      if (hasnonascii(p)) { warnings++; continue }
      npath[lk]++; pathof[lk, npath[lk]] = p
    }
    nd = splitlist(c[6], toks)
    for (i = 1; i <= nd; i++) {
      d = trim(toks[i]); if (nodash(d) || d == "") continue
      ndep[lk]++; depof[lk, ndep[lk]] = d
    }
    next
  }
  if (mode == "task") {
    tid = c[2]; tkey = c[3]; tlane = c[4]; tasks++
    if (tid in taskseen) err("*", "任务号重复：" tid)
    taskseen[tid] = 1; taskorder[tasks] = tid
    tlk[tid] = tkey SUBSEP tlane
    nd = splitlist(c[7], toks)
    for (i = 1; i <= nd; i++) {
      d = trim(toks[i]); if (nodash(d) || d == "") continue
      tdn[tid]++; tdep[tid, tdn[tid]] = d
    }
    split(tkey, kk2, " "); tlk[tid] = kk2[1] SUBSEP tlane
  }
}
END {
  for (key in pk) {
    s = keyslanes[key]
    n = split(s, ln, SUBSEP)
    for (a = 2; a <= n; a++) for (b = a + 1; b <= n; b++) {
      la = key SUBSEP ln[a]; lb = key SUBSEP ln[b]
      for (x = 1; x <= npath[la]; x++) for (y = 1; y <= npath[lb]; y++) {
        p = pathof[la, x]; q = pathof[lb, y]
        if (p == q || index(p, q "/") == 1 || index(q, p "/") == 1)
          err(key, "泳道「" ln[a] "」与「" ln[b] "」只准写重叠：" p " ⟷ " q)
      }
    }
  }
  for (lk in laneseen) {
    split(lk, parts, SUBSEP)
    for (x = 1; x <= ndep[lk]; x++) {
      d = depof[lk, x]
      if (!((parts[1] SUBSEP d) in laneseen)) err(parts[1], "泳道「" parts[2] "」依赖不存在的泳道「" d "」")
    }
  }
  for (lk in laneseen) { alive[lk] = 1 }
  changed = 1
  while (changed) {
    changed = 0
    for (lk in alive) {
      split(lk, parts, SUBSEP); ok = 1
      for (x = 1; x <= ndep[lk]; x++) { dk = parts[1] SUBSEP depof[lk, x]; if ((dk in alive) && dk != lk) ok = 0; if (dk == lk) ok = 0 }
      if (ok) { delete alive[lk]; changed = 1 }
    }
  }
  for (lk in alive) { split(lk, parts, SUBSEP); err(parts[1], "泳道「" parts[2] "」依赖成环") }
  for (pa in phaseass) {
    if (!(pa in owner)) { split(pa, pp, SUBSEP); err(pp[1], "断言 " pp[2] " 没有泳道认领") }
  }
  for (pa in owner) {
    split(pa, pp, SUBSEP)
    if ((pp[1] in pk) && !(pa in phaseass)) err(pp[1], "泳道「" owner[pa] "」含不在阶段覆盖范围内的断言 " pp[2])
  }
  for (tid in taskseen) {
    if (!(tlk[tid] in laneseen)) { split(tlk[tid], pp, SUBSEP); err(pp[1], "任务 " tid " 的泳道「" pp[2] "」不在泳道表里") }
    for (x = 1; x <= tdn[tid]; x++) if (!(tdep[tid, x] in taskseen)) { split(tlk[tid], pq, SUBSEP); err(pq[1], "任务 " tid " 依赖不存在的任务 " tdep[tid, x]) }
    talive[tid] = 1
  }
  changed = 1
  while (changed) {
    changed = 0
    for (tid in talive) {
      ok = 1
      for (x = 1; x <= tdn[tid]; x++) { d = tdep[tid, x]; if ((d in talive)) ok = 0 }
      if (ok) { delete talive[tid]; changed = 1 }
    }
  }
  for (tid in talive) { split(tlk[tid], pq, SUBSEP); err(pq[1], "任务 " tid " 依赖成环") }
  printf "LINT=%s errors=%d warnings=%d lanes=%d tasks=%d\n", (errors == 0 ? "ok" : "fail"), errors, warnings, lanes, tasks
}
' "$FILE")"

printf '%s\n' "$RESULT"
case "$RESULT" in
  *"LINT=ok"*) exit 0 ;;
  *) exit 1 ;;
esac
