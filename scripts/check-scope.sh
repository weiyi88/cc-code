#!/usr/bin/env bash
# cc-code Plugin - check-fix 的确定性小工具（零 LLM）
# 用法: bash check-scope.sh <子命令> [参数]   项目根取 cwd（需含 .cc-code/）
#   scope            算文件清单 → 对比基线 → 写 changed.list，输出本次改动数与指纹
#   deps [深度]      读 changed.list，用 codegraph node 逐层扩出依赖这些文件的文件（缺省 2 层，写 deps.list）
#   pass [范围说明]  检测符合：基线前移到当前，写入状态
#   fail <n> [说明]  检测不符合（n 项）：写入状态，不动基线
#   verify           核对：状态 + 指纹；退出码 0 符合且一致 / 1 未检测 / 2 不符合 / 3 过期 / 4 非 cc-code 项目
# 产物只落 .cc-code/docs/qa/artifacts/check/（该目录被 init 忽略，不进 git）：
#   baseline.manifest  上次「检测符合」时的文件清单（路径 → 内容哈希）
#   manifest.now       本次文件清单
#   changed.list       本次改动（A 新增 / M 修改 / D 删除 / S 规格文件变了），制表符分隔
#   deps.list          依赖改动文件的文件
#   state              检测状态（result / fingerprint / date / scope）
# 指纹 = 当前全部源文件 + 规格文件（prd/ux/design/api/data/project）内容的摘要：只看内容，commit 前后不变。
# 脚本只做机械动作，不改任何项目文件；不判断需求是否满足（那是检测员的事）。
set -euo pipefail

SUB="${1:-}"
[ $# -gt 0 ] && shift

ROOT="$(pwd)"
CC="$ROOT/.cc-code"
RUN="$CC/docs/qa/artifacts/check"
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

# stdin: 每行一个路径（相对项目根）；stdout: 哈希<TAB>路径
hash_paths() {
  local list="$RUN/.paths.tmp" out="$RUN/.hashes.tmp"
  cat > "$list"
  if [ ! -s "$list" ]; then
    rm -f "$list" "$out"
    return 0
  fi
  if command -v git >/dev/null 2>&1 && git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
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
  if command -v git >/dev/null 2>&1 && git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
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
    for f in prd ux design api data project; do
      if [ -f "$CC/active/$f.md" ]; then printf '%s\n' ".cc-code/active/$f.md"; fi
    done | hash_paths | awk -F'\t' '{ printf "%s\tSPEC:%s\n", $1, $2 }'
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

case "$SUB" in
  scope)
    build_manifest
    FP="$(fingerprint_now)"
    if [ -f "$RUN/baseline.manifest" ]; then
      BASE="exists"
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
    echo "用法: bash check-scope.sh scope | deps [深度] | pass [范围] | fail <n> [说明] | verify"
    exit 64
    ;;
esac
