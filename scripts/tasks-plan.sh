#!/usr/bin/env bash
# cc-code Plugin - tasks.md 调度与归属（零 LLM，只读）
# 用法:
#   bash tasks-plan.sh plan <选择器> [--done <已完成任务号>] [--file <tasks.md>]
#       选择器 = 阶段名（phase2）/ 增量号（F-3）/ 改版（匹配所有「改版：…」行）
#       --done  逗号分隔的任务号，可写区间（T1-T5 或 T1–T5；1.19.0 起带模块码的新任务号写 T-LG-1~T-LG-3）；泳道的任务全在其中 → 该泳道 done（续跑跳过）
#       输出（每行一个事实，主控照抄进派单，不自己推理）：
#         STATE=ok|none|invalid     none = 该选择器下没有泳道（单线程合法）；invalid = 体检不过（附 ERROR 行）
#         SELECTOR= LANES= CONCURRENCY= LAYERS= PARALLEL=yes|no ALLDONE=yes|no
#         LAYER <n> | 泳道甲 ; 泳道乙
#         LANE <名> | LAYER <n> | DEPS <…> | WRITE <…> | ASSERT <…> | TASKS <T…> | STATUS todo|done
#   bash tasks-plan.sh owners <changed.list> [--file <tasks.md>]
#       读 check-scope.sh 产出的 changed.list（状态<TAB>路径），按各泳道「只准写」归属（最长前缀优先）
#         SHARD <阶段/增量> | <泳道> | ASSERT <…> | FILES <f1,f2>
#         UNOWNED <文件>              不属于任何泳道
#         ESCALATE <阶段/增量>        改到了「地基」泳道的文件 → 该阶段范围升级为全部断言
# 退出码: 0 ok / 1 invalid / 2 none（无泳道）/ 3 用法错误 / 4 找不到 tasks.md
# 体检规则唯一出处 = tasks-lint.sh；本脚本先调它，只把与选择器相关的 ERROR 当作 invalid。
set -euo pipefail
export LC_ALL=C

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUB="${1:-}"
[ $# -gt 0 ] && shift

ARG1="${1:-}"
[ $# -gt 0 ] && shift
FILE="$(pwd)/.cc-code/active/tasks.md"
DONE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --file) FILE="${2:-}"; shift 2 ;;
    --done) DONE="${2:-}"; shift 2 ;;
    *) echo "用法: tasks-plan.sh plan <选择器> [--done …] | owners <changed.list> [--file …]"; exit 3 ;;
  esac
done

if [ ! -f "$FILE" ]; then
  echo "STATE=none（没有 ${FILE}）"
  exit 4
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
function hasnonascii(s) { return match(s, /[^ -~]/) > 0 }
function splitlist(s, arr,   t) { t = s; gsub(/、|，|;|；/, ",", t); return split(t, arr, ",") }
function readtables(   n, i, c, h1, h2, key, lk, np, nd, toks, p, d, tid) {
  mode = ""
  while ((getline line < FILE) > 0) {
    if (line !~ /^[ \t]*\|/) { if (line !~ /^[ \t]*$/) mode = ""; continue }
    n = split(line, c, "|")
    for (i = 1; i <= n; i++) c[i] = trim(c[i])
    h1 = c[2]; h2 = c[3]
    if (h1 ~ /^:?-+:?$/) continue
    if (h1 == "阶段" && h2 ~ /^目标/) { mode = "phase"; continue }
    if (h1 ~ /^阶段 \/ 增量/ && h2 == "泳道") { mode = "lane"; continue }
    if (h1 == "任务号") { mode = "task"; continue }
    if (mode == "") continue
    if (line ~ /\[[^]]*\]/) continue
    split(h1, kk, " "); key = kk[1]
    if (h1 ~ /^改版/) key = h1
    if (mode == "lane") {
      lk = key SUBSEP c[3]
      if (!(lk in lanerow)) { nl++; lanelist[nl] = lk }
      lanerow[lk] = 1; lkey[lk] = key; lname[lk] = c[3]; lassert[lk] = c[4]
      np = splitlist(c[5], toks); lwrite[lk] = ""; lpn[lk] = 0
      for (i = 1; i <= np; i++) {
        p = normpath(toks[i]); if (p == "") continue
        q = toks[i]; gsub(/`/, "", q); lwrite[lk] = lwrite[lk] (lwrite[lk] == "" ? "" : ",") trim(q)
        if (hasnonascii(p)) continue
        lpn[lk]++; lpath[lk, lpn[lk]] = p
      }
      nd = splitlist(c[6], toks); ldeps[lk] = ""; ldn[lk] = 0
      for (i = 1; i <= nd; i++) { d = trim(toks[i]); if (nodash(d) || d == "") continue; ldn[lk]++; ldep[lk, ldn[lk]] = d; ldeps[lk] = ldeps[lk] (ldeps[lk] == "" ? "" : ",") d }
    } else if (mode == "task") {
      tid = c[2]; split(c[3], kk2, " "); tk = kk2[1]; if (c[3] ~ /^改版/) tk = c[3]
      tl = tk SUBSEP c[4]
      ttasks[tl] = ttasks[tl] (ttasks[tl] == "" ? "" : ",") tid
      tcount[tl]++
    }
  }
  close(FILE)
}
'

case "$SUB" in
  plan)
    SEL="$ARG1"
    [ -n "$SEL" ] || { echo "用法: tasks-plan.sh plan <选择器> [--done …]"; exit 3; }
    LINT_OUT="$(bash "$HERE/tasks-lint.sh" "$FILE" 2>&1 || true)"
    LINT_OUT="$LINT_OUT" awk -v FILE="$FILE" -v SEL="$SEL" -v DONE="$DONE" '
    '"$PARSE"'
    function matches(key) { return (SEL == "改版") ? (key ~ /^改版/) : (key == SEL) }
    BEGIN {
      FS = "|"; nl = 0
      conc = 3
      while ((getline line < FILE) > 0) if (match(line, /并发上限[^0-9]*[0-9]+/)) { t = substr(line, RSTART, RLENGTH); match(t, /[0-9]+/); conc = substr(t, RSTART, RLENGTH) + 0; break }
      close(FILE)
      readtables()
      gsub(/–/, "-", DONE); nd0 = split(DONE, dl, /[,，、 ]+/)
      for (i = 1; i <= nd0; i++) {
        d = trim(dl[i]); if (d == "") continue
        if (d ~ /^T[0-9]+-T?[0-9]+$/) {
          split(d, rr, "-"); a = substr(rr[1], 2) + 0; b = rr[2]; sub(/^T/, "", b); b = b + 0
          for (x = a; x <= b && x - a < 2000; x++) donetask["T" x] = 1
        } else if (index(d, "~") > 0) {
          split(d, rr, "~"); ra = trim(rr[1]); rb = trim(rr[2])
          if (match(ra, /[0-9]+$/)) {
            pre = substr(ra, 1, RSTART - 1); a = substr(ra, RSTART) + 0
            if (rb ~ /^[0-9]+$/) b = rb + 0
            else if (match(rb, /[0-9]+$/)) b = substr(rb, RSTART) + 0
            else b = a
            for (x = a; x <= b && x - a < 2000; x++) donetask[pre x] = 1
          } else donetask[d] = 1
        } else donetask[d] = 1
      }
      nerr = 0; nlines = split(ENVIRON["LINT_OUT"], ll, "\n")
      for (i = 1; i <= nlines; i++) if (ll[i] ~ /^ERROR \[/) {
        if (index(ll[i], "[" SEL "]") == 7 || index(ll[i], "[*]") == 7 || (SEL == "改版" && ll[i] ~ /^ERROR \[改版/)) { errs[++nerr] = ll[i] }
      }
      m = 0
      for (i = 1; i <= nl; i++) { lk = lanelist[i]; if (matches(lkey[lk])) { m++; sel[m] = lk } }
      if (nerr > 0) {
        print "STATE=invalid"; print "SELECTOR=" SEL
        for (i = 1; i <= nerr; i++) print errs[i]
        exit 1
      }
      if (m == 0) { print "STATE=none"; print "SELECTOR=" SEL; print "LANES=0"; print "CONCURRENCY=" conc; print "PARALLEL=no"; print "ALLDONE=no"; exit 2 }
      for (i = 1; i <= m; i++) layer[sel[i]] = 1
      changed = 1; guard = 0
      while (changed && guard < 100) {
        changed = 0; guard++
        for (i = 1; i <= m; i++) {
          lk = sel[i]
          for (x = 1; x <= ldn[lk]; x++) {
            dk = lkey[lk] SUBSEP ldep[lk, x]
            if ((dk in layer) && layer[dk] + 1 > layer[lk]) { layer[lk] = layer[dk] + 1; changed = 1 }
          }
        }
      }
      maxl = 0
      for (i = 1; i <= m; i++) if (layer[sel[i]] > maxl) maxl = layer[sel[i]]
      parallel = "no"; alldone = "yes"
      for (L = 1; L <= maxl; L++) {
        names = ""; cnt = 0
        for (i = 1; i <= m; i++) { lk = sel[i]; if (layer[lk] == L) {
          st = "todo"
          if (tcount[lk] > 0) { st = "done"; nt = split(ttasks[lk], tl2, ","); for (y = 1; y <= nt; y++) if (!(tl2[y] in donetask)) st = "todo" }
          lstat[lk] = st
          if (st == "todo") { cnt++; alldone = "no" }
          names = names (names == "" ? "" : " ; ") lname[lk]
        } }
        lline[L] = "LAYER " L " | " names
        if (cnt >= 2) parallel = "yes"
      }
      print "STATE=ok"; print "SELECTOR=" SEL; print "LANES=" m; print "CONCURRENCY=" conc; print "LAYERS=" maxl
      print "PARALLEL=" parallel; print "ALLDONE=" alldone
      for (L = 1; L <= maxl; L++) print lline[L]
      for (i = 1; i <= m; i++) { lk = sel[i]
        printf "LANE %s | LAYER %d | DEPS %s | WRITE %s | ASSERT %s | TASKS %s | STATUS %s\n", lname[lk], layer[lk], (ldeps[lk] == "" ? "-" : ldeps[lk]), (lwrite[lk] == "" ? "-" : lwrite[lk]), (lassert[lk] == "" ? "-" : lassert[lk]), (ttasks[lk] == "" ? "-" : ttasks[lk]), lstat[lk]
      }
      exit 0
    }
    ' </dev/null
    ;;

  owners)
    CL="$ARG1"
    [ -f "$CL" ] || { echo "用法: tasks-plan.sh owners <changed.list>"; exit 3; }
    awk -v FILE="$FILE" -v CL="$CL" '
    '"$PARSE"'
    BEGIN {
      FS = "|"; nl = 0
      readtables()
      nk = 0
      while ((getline line < CL) > 0) {
        n = split(line, f, "\t"); st = f[1]; path = f[2]
        if (st == "S" || path == "" || path ~ /^\.cc-code\//) continue
        owned = 0
        delete bestlen; delete bestlane
        for (i = 1; i <= nl; i++) {
          lk = lanelist[i]
          for (x = 1; x <= lpn[lk]; x++) {
            p = lpath[lk, x]
            if (path == p || index(path, p "/") == 1) {
              g = lkey[lk]
              if (!(g in bestlen) || length(p) > bestlen[g]) { bestlen[g] = length(p); bestlane[g] = lk }
            }
          }
        }
        any = 0
        for (g in bestlane) {
          any = 1; lk = bestlane[g]
          if (!(lk in shardseen)) { ns++; shardlist[ns] = lk; shardseen[lk] = 1 }
          shardfiles[lk] = shardfiles[lk] (shardfiles[lk] == "" ? "" : ",") path
          if (lname[lk] == "地基") esc[g] = 1
        }
        if (!any) { nu++; unowned[nu] = path }
      }
      for (i = 1; i <= ns; i++) { lk = shardlist[i]
        printf "SHARD %s | %s | ASSERT %s | FILES %s\n", lkey[lk], lname[lk], (lassert[lk] == "" ? "-" : lassert[lk]), shardfiles[lk] }
      for (i = 1; i <= nu; i++) print "UNOWNED " unowned[i]
      for (g in esc) print "ESCALATE " g
      if (ns == 0 && nu == 0) print "OWNERS=empty"
      exit 0
    }
    ' </dev/null
    ;;

  *)
    echo "用法: tasks-plan.sh plan <选择器> [--done …] | owners <changed.list>"
    exit 3
    ;;
esac
