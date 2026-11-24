#!/usr/bin/env bash
# cc-code Plugin - check-fix 的确定性小工具（零 LLM）
# 用法: bash check-scope.sh <子命令> [参数]   项目根取 cwd（需含 .cc-code/）
#   scope            算文件清单 → 对比已交付基线 → 写 changed.list，输出本次改动数与指纹
#                    基线优先级：远端主干 origin/<主干>（各分支各测各的，含未提交改动）
#                    → 无远端 / 主干不可达 → 回退本机 baseline.manifest（上次「符合」时）
#   assertions       从规格文件 diff 抽本次新增 / 改写的断言号（写 assertions.list，检测点的「新需求」来源）
#   bugs             读 active/bugs.md：数「待修复」工单，输出 BUGS_PENDING 与工单清单
#   deps [深度]      读 changed.list，用 codegraph node 逐层扩出依赖这些文件的文件（缺省 2 层，写 deps.list）
#   rerun            重跑 .cc-code/test/check/ 下全部 run.sh（find 递归，兼容模块目录与 bug-* 子目录）；任一失败退出码 1（deploy 的主干重跑用）
#   covers [清单]    读断言号清单（缺省 assertions.list），对照 test/check/<模块码>/covers.list 的指纹：
#                    REUSE（断言原文没变，脚本可复用）/ STALE（断言原文已改，脚本要复判）/ NEW（无记录）
#                    指纹 = 该断言号在规格原文（旧 prd|ux|api|data.md 与目录化
#                    active/global/*.md、active/modules/*/*.md、active/pages/*/ux.md）行串的 md5，脚本现算
#   covers-write <模块码> <断言号> <脚本相对路径>
#                    对 test/check/<模块码>/covers.list 就地追加/更新一行（断言号	指纹	脚本路径），指纹现算
#   pass [范围说明]  检测符合：基线前移到当前，写入状态
#   fail <n> [说明]  检测不符合（n 项）：写入状态，不动基线
#   verify           核对：状态 + 指纹；退出码 0 符合且一致 / 1 未检测 / 2 不符合 / 3 过期 / 4 非 cc-code 项目
# 产物只落 .cc-code/docs/check/artifacts/check/（该目录被 init 忽略，不进 git）：
#   baseline.manifest  上次「检测符合」时的文件清单（路径 → 内容哈希；无远端时的回退基线）
#   manifest.now       本次文件清单
#   changed.list       本次改动（A 新增 / M 修改 / D 删除 / S 规格文件变了），制表符分隔
#   assertions.list    本次规格改动里新增 / 改写的断言号（每行一个）
#   deps.list          依赖改动文件的文件
#   state              检测状态（result / fingerprint / date / scope）
#   delivered          （1.30.0 起停用：唯一读方 team-check.sh branch 已退役，pr 不再写入）
# 指纹 = 当前全部源文件 + 规格文件（prd/ux/design/api/data/project）内容的摘要：只看内容，commit 前后不变。
# 脚本只做机械动作，不改任何项目文件；不判断需求是否满足（那是检测员的事）。
set -euo pipefail

SUB="${1:-}"
[ $# -gt 0 ] && shift

ROOT="$(pwd)"
CC="$ROOT/.cc-code"
RUN="$CC/docs/check/artifacts/check"
TAB="$(printf '\t')"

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

md5_stdin() {
  if command -v md5sum >/dev/null 2>&1; then
    md5sum | awk '{print $1}'
  elif command -v md5 >/dev/null 2>&1; then
    md5 -q
  else
    cksum | awk '{print $1 "-" $2}'
  fi
}

# 规格文件清单（指纹用）：旧单文件 + 目录化（global / modules / pages），存在即纳入。
# 旧结构下这三类目录不存在，输出与改动前一致。
spec_fingerprint_files() {
  local f
  for f in prd ux api data; do
    if [ -f "$CC/active/$f.md" ]; then printf '%s\n' "$CC/active/$f.md"; fi
  done
  if [ -d "$CC/active/global" ]; then
    find "$CC/active/global" -maxdepth 1 -type f -name '*.md' -print
  fi
  if [ -d "$CC/active/modules" ]; then
    find "$CC/active/modules" -mindepth 2 -maxdepth 2 -type f -name '*.md' -print
  fi
  if [ -d "$CC/active/pages" ]; then
    find "$CC/active/pages" -mindepth 2 -maxdepth 2 -type f -name 'ux.md' -print
  fi
  return 0
}

# 断言来源清单：旧 prd/ux + 目录化 global/*.md、modules/*/prd.md、pages/*/ux.md。
# 旧结构下等同一句 for f in prd ux。
spec_assert_files() {
  local f
  for f in prd ux; do
    if [ -f "$CC/active/$f.md" ]; then printf '%s\n' "$CC/active/$f.md"; fi
  done
  if [ -d "$CC/active/global" ]; then
    find "$CC/active/global" -maxdepth 1 -type f -name '*.md' -print
  fi
  if [ -d "$CC/active/modules" ]; then
    find "$CC/active/modules" -mindepth 2 -maxdepth 2 -type f -name 'prd.md' -print
  fi
  if [ -d "$CC/active/pages" ]; then
    find "$CC/active/pages" -mindepth 2 -maxdepth 2 -type f -name 'ux.md' -print
  fi
  return 0
}

# 断言指纹 = 该断言号在规格原文行串（LC_ALL=C 排序后拼接）的 md5；
# 同一指纹两处现算（covers 与 covers-write），断言原文一变指纹即变。
fingerprint_of() {
  local id="$1"
  { spec_fingerprint_files | while IFS= read -r f; do grep -hF "$id" "$f" || true; done; } | LC_ALL=C sort | md5_stdin
}

# 规格路径判定：旧单文件与目录化规格都算 S 类（差异口径，不进代码清单）
is_spec_path() {
  case "$1" in
    .cc-code/active/prd.md|.cc-code/active/ux.md|.cc-code/active/design.md|.cc-code/active/api.md|.cc-code/active/data.md|.cc-code/active/project.md) return 0 ;;
    .cc-code/active/global/*.md|.cc-code/active/modules/*/*.md|.cc-code/active/pages/*/ux.md) return 0 ;;
  esac
  return 1
}

# git 模式下的规格差异：旧 prd/ux + 目录化 global / modules / pages（新增行交给上层抽断言）
spec_diff_git() {
  local B="$1" f P d
  for f in prd ux; do
    P=".cc-code/active/$f.md"
    if [ -f "$ROOT/$P" ]; then
      git -C "$ROOT" diff --unified=0 "$B" -- "$P" 2>/dev/null || true
    fi
  done
  for d in global modules pages; do
    if [ -d "$ROOT/.cc-code/active/$d" ]; then
      git -C "$ROOT" diff --unified=0 "$B" -- ".cc-code/active/$d" 2>/dev/null || true
    fi
  done
  return 0
}

# 未跟踪的规格文件（git diff 看不到）原文：新建 modules/pages 文件也能抽到断言
spec_untracked_content() {
  git -C "$ROOT" ls-files --others --exclude-standard -- .cc-code/active 2>/dev/null \
    | while IFS= read -r P; do
        if is_spec_path "$P"; then cat "$ROOT/$P" 2>/dev/null || true; fi
      done
  return 0
}

# 远端主干引用：有则输出 origin/<主干>，无则输出空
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

# stdin: 每行一个路径（相对项目根）；stdout: 哈希<TAB>路径
hash_paths() {
  local list="$RUN/.paths.tmp" out="$RUN/.hashes.tmp"
  cat > "$list"
  if [ ! -s "$list" ]; then
    rm -f "$list" "$out"
    return 0
  fi
  if in_git; then
    (cd "$ROOT" && git hash-object --no-filters --stdin-paths < "$list" > "$out")
  elif command -v shasum >/dev/null 2>&1; then
    (cd "$ROOT" && while IFS= read -r p; do shasum -a 256 "$p" | cut -d' ' -f1; done < "$list" > "$out")
  elif command -v sha256sum >/dev/null 2>&1; then
    (cd "$ROOT" && while IFS= read -r p; do sha256sum "$p" | cut -d' ' -f1; done < "$list" > "$out")
  else
    (cd "$ROOT" && while IFS= read -r p; do cksum "$p" | awk '{print $1 "-" $2}'; done < "$list" > "$out")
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

# 规格清单（manifest 用，相对项目根）：旧单文件 + 目录化规格；存在即纳入。
spec_manifest_paths() {
  local f
  for f in prd ux design api data project; do
    if [ -f "$CC/active/$f.md" ]; then printf '%s\n' ".cc-code/active/$f.md"; fi
  done
  if [ -d "$CC/active/global" ]; then
    ( cd "$ROOT" && find .cc-code/active/global -maxdepth 1 -type f -name '*.md' -print )
  fi
  if [ -d "$CC/active/modules" ]; then
    ( cd "$ROOT" && find .cc-code/active/modules -mindepth 2 -maxdepth 2 -type f -name '*.md' -print )
  fi
  if [ -d "$CC/active/pages" ]; then
    ( cd "$ROOT" && find .cc-code/active/pages -mindepth 2 -maxdepth 2 -type f -name 'ux.md' -print )
  fi
  return 0
}

build_manifest() {
  {
    list_code_files | hash_paths
    spec_manifest_paths | hash_paths | awk -F'\t' '{ printf "%s\tSPEC:%s\n", $1, $2 }'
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

# ── scope：本次改动 vs 已交付基线 ──
# git 模式：对比远端主干（当前工作区含未提交改动 vs origin/<主干>）。
# 只对「候选文件」算两侧哈希（base..HEAD 的 diff ∪ 未提交改动），不做全仓两遍哈希。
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
  LC_ALL=C sort -u "$RUN/.cand.tmp" | grep -v -e '/$' -e '^\.codegraph/' -e '^node_modules/' -e '^\.git/' -e '^$' > "$RUN/.cand2.tmp" || true
  mv "$RUN/.cand2.tmp" "$RUN/.cand.tmp"

  : > "$RUN/changed.list"
  while IFS= read -r p; do
    [ -n "$p" ] || continue
    case "$p" in .cc-code/active/*) if is_spec_path "$p"; then SPEC=1; else SPEC=0; fi ;; *) SPEC=0 ;; esac
    if [ "$SPEC" = "1" ]; then
      printf 'S\t%s\n' "$p" >> "$RUN/changed.list"
      continue
    fi
    if [ -f "$ROOT/$p" ]; then
      DISK="$(hash_stdin < "$ROOT/$p")"
    else
      DISK=""
    fi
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
  # 规格文件在 base 有而现在没有（被删）也要记：旧单文件 + 目录化规格
  {
    for f in prd ux design api data project; do printf '.cc-code/active/%s.md\n' "$f"; done
    git -C "$ROOT" ls-tree -r --name-only "$BASE" -- .cc-code/active/global .cc-code/active/modules .cc-code/active/pages 2>/dev/null || true
  } | while IFS= read -r P; do
    [ -n "$P" ] || continue
    is_spec_path "$P" || continue
    if [ ! -f "$ROOT/$P" ] && git -C "$ROOT" cat-file -e "$BASE:$P" 2>/dev/null; then
      printf 'S\t%s\n' "$P" >> "$RUN/changed.list"
    fi
  done
  LC_ALL=C sort -t "$TAB" -k2,2 -o "$RUN/changed.list" "$RUN/changed.list"
  rm -f "$RUN/.cand.tmp"
}

# 回退模式：对比本机 baseline.manifest（原 1.17.0 行为）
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

case "$SUB" in
  scope)
    build_manifest
    FP="$(fingerprint_now)"
    BASE_REF="$(trunk_ref)"
    if [ -n "$BASE_REF" ] && [ "$BASE_REF" != "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null || echo '')" ]; then
      scope_git "$BASE_REF"
      BASE="trunk($BASE_REF)"
    elif [ -n "$BASE_REF" ]; then
      # 当前就在远端主干引用的本地分支上（直接在主干开发）：vs 远端主干，即「还没交付的那部分」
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
    CODE_N="$(awk -F'\t' '$1 != "S"' "$RUN/changed.list" | wc -l | tr -d ' ')"
    SPEC_N="$(awk -F'\t' '$1 == "S"' "$RUN/changed.list" | wc -l | tr -d ' ')"
    echo "BASELINE=$BASE"
    echo "CHANGED_CODE=$CODE_N"
    echo "CHANGED_SPEC=$SPEC_N"
    echo "FINGERPRINT=$FP"
    echo "LIST=$RUN/changed.list"
    ;;

  assertions)
    BASE_REF="$(trunk_ref)"
    ON_TRUNK=no
    if [ -n "$BASE_REF" ]; then
      CUR="$(git -C "$ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null || echo '')"
      [ "$CUR" = "${BASE_REF#origin/}" ] && ON_TRUNK=yes
      if [ "$ON_TRUNK" = "yes" ]; then
        # 在主干上：还没推送的提交 + 未提交改动，就是本次规格改动
        UP="$(git -C "$ROOT" rev-parse "$BASE_REF" 2>/dev/null || true)"
        spec_diff_git "$UP" | grep '^+[^+]' | grep -v '^+++' > "$RUN/.specdiff.tmp" || true
        spec_untracked_content >> "$RUN/.specdiff.tmp"
      else
        spec_diff_git "$BASE_REF" | grep '^+[^+]' | grep -v '^+++' > "$RUN/.specdiff.tmp" || true
        spec_untracked_content >> "$RUN/.specdiff.tmp"
      fi
    else
      # 无远端：全部现有规格里的断言号都算「本次」（等同首次全量）
      spec_assert_files | while IFS= read -r f; do cat "$f"; done > "$RUN/.specdiff.tmp" || true
    fi
    grep -oE '(A|T)-[A-Za-z0-9]+-[0-9]+|A[0-9]+|U-[A-Za-z0-9]+\.[0-9]+\.[ilsem]|U[0-9]+\.[0-9]+\.[ilsem]' "$RUN/.specdiff.tmp" 2>/dev/null \
      | LC_ALL=C sort -u > "$RUN/assertions.list" || true
    rm -f "$RUN/.specdiff.tmp"
    echo "ASSERTIONS=$(wc -l < "$RUN/assertions.list" | tr -d ' ')"
    echo "LIST=$RUN/assertions.list"
    ;;

  bugs)
    B="$CC/active/bugs.md"
    if [ ! -f "$B" ]; then
      echo "BUGS_PENDING=0"
      exit 0
    fi
    N="$(grep -cE '状态：待修复' "$B" || true)"
    N="${N:-0}"
    echo "BUGS_PENDING=$N"
    if [ "$N" -gt 0 ]; then
      grep -E '^## B-[0-9]+' "$B" | sed 's/^## //' || true
    fi
    exit 0
    ;;

  deps)
    DEPTH="${1:-2}"
    : > "$RUN/deps.list"
    if ! command -v codegraph >/dev/null 2>&1 || [ ! -d "$ROOT/.codegraph" ]; then
      echo "DEPS=skipped（codegraph 未安装或未建索引，只测改动文件本身）"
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
    TOTAL=0
    FAILED=0
    find "$CC/test/check" -type f -name run.sh 2>/dev/null | LC_ALL=C sort > "$RUN/.rerun.tmp" || true
    while IFS= read -r R; do
      [ -f "$R" ] || continue
      TOTAL=$((TOTAL + 1))
      NAME="${R#"$CC"/test/check/}"
      NAME="${NAME%/run.sh}"
      if OUT="$(cd "$ROOT" && bash "$R" 2>&1)"; then
        echo "=== $NAME PASS"
      else
        FAILED=$((FAILED + 1))
        echo "=== $NAME FAIL"
        printf '%s\n' "$OUT"
      fi
    done < "$RUN/.rerun.tmp"
    rm -f "$RUN/.rerun.tmp"
    echo "RERUN total=$TOTAL failed=$FAILED"
    if [ "$FAILED" -gt 0 ]; then
      exit 1
    fi
    exit 0
    ;;

  covers)
    AL="${1:-$RUN/assertions.list}"
    if [ ! -f "$AL" ]; then
      echo "用法: check-scope.sh covers [断言号清单]（缺省 $RUN/assertions.list）；清单不存在，先跑 scope+assertions"
      exit 3
    fi
    TOTAL=0; N_REUSE=0; N_STALE=0; N_NEW=0
    while IFS= read -r ID; do
      ID="$(printf '%s' "$ID" | tr -d '[:space:]')"
      [ -n "$ID" ] || continue
      TOTAL=$((TOTAL + 1))
      MOD="$(printf '%s' "$ID" | sed -nE 's/^[A-Za-z]+-([A-Za-z0-9]+)-[0-9]+$/\1/p')"
      [ -n "$MOD" ] || MOD=UNKNOWN
      CV="$CC/test/check/$MOD/covers.list"
      LINE=""
      [ -f "$CV" ] && LINE="$(awk -F'\t' -v id="$ID" '$1 == id { print $2 "\t" $3; exit }' "$CV")"
      if [ -z "$LINE" ]; then
        N_NEW=$((N_NEW + 1))
        echo "NEW $ID"
      else
        SFP="${LINE%%"$TAB"*}"
        SCRIPT="${LINE#*"$TAB"}"; SCRIPT="${SCRIPT#*"$TAB"}"
        if [ "$SFP" = "$(fingerprint_of "$ID")" ]; then
          N_REUSE=$((N_REUSE + 1))
          echo "REUSE $ID $SCRIPT"
        else
          N_STALE=$((N_STALE + 1))
          echo "STALE $ID $SCRIPT 断言原文已改"
        fi
      fi
    done < "$AL"
    echo "COVERS=ok total=$TOTAL reuse=$N_REUSE stale=$N_STALE new=$N_NEW"
    exit 0
    ;;

  covers-write)
    MOD="${1:-}"; ID="${2:-}"; SCRIPT="${3:-}"
    if [ -z "$MOD" ] || [ -z "$ID" ] || [ -z "$SCRIPT" ]; then
      echo "用法: check-scope.sh covers-write <模块码> <断言号> <脚本相对路径>"
      exit 3
    fi
    D="$CC/test/check/$MOD"
    mkdir -p "$D"
    CV="$D/covers.list"
    FP="$(fingerprint_of "$ID")"
    { [ -f "$CV" ] && awk -F'\t' -v id="$ID" '$1 != id' "$CV"; printf '%s\t%s\t%s\n' "$ID" "$FP" "$SCRIPT"; } | LC_ALL=C sort > "$CV.tmp"
    mv "$CV.tmp" "$CV"
    echo "COVERS-WRITE $ID → $MOD/covers.list 指纹=$FP 脚本=$SCRIPT"
    exit 0
    ;;

  pass)
    build_manifest
    FP="$(fingerprint_now)"
    cp "$RUN/manifest.now" "$RUN/baseline.manifest"
    state_write "符合" "$FP" "${1:-}"
    echo "STATE=符合"
    echo "FINGERPRINT=$FP"
    echo "STATUS_LINE=检测：符合 · 范围：${1:-本次改动} · 指纹：$FP · $(date +%F)"
    ;;

  fail)
    N="${1:-}"
    case "$N" in ''|*[!0-9]*) echo "用法: check-scope.sh fail <不符合项数> [说明]"; exit 64 ;; esac
    build_manifest
    FP="$(fingerprint_now)"
    state_write "不符合($N)" "$FP" "${2:-}"
    echo "STATE=不符合($N)"
    echo "FINGERPRINT=$FP"
    echo "STATUS_LINE=检测：不符合（$N 项） · 范围：${2:-本次改动} · 指纹：$FP · $(date +%F)"
    ;;

  verify)
    RES="$(state_get result)"
    if [ -z "$RES" ]; then
      echo "检测：未检测（先跑 /cc-code:check-fix）"
      exit 1
    fi
    build_manifest
    FP="$(fingerprint_now)"
    if [ "$FP" != "$(state_get fingerprint)" ]; then
      echo "检测：过期（检测之后代码或规格又变了，需重新 /cc-code:check-fix）"
      exit 3
    fi
    case "$RES" in
      符合) echo "检测：符合 · 范围：$(state_get scope) · 指纹：$FP · $(state_get date)"; exit 0 ;;
      *) echo "检测：$RES · 不能交付（先 /cc-code:check-fix）"; exit 2 ;;
    esac
    ;;

  *)
    echo "用法: bash check-scope.sh scope | assertions | bugs | deps [深度] | rerun | covers [清单] | covers-write <模块码> <断言号> <脚本> | pass [范围] | fail <n> [说明] | verify"
    exit 64
    ;;
esac
