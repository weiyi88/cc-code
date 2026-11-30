#!/usr/bin/env bash
# cc-code 检测范围与检测脚本工具（零 LLM）。项目根 = 当前目录（需含 .cc-code/）。
#
#   scope              本次改动：当前工作区（含未提交）对比远端主干；无远端回退本机上次「符合」的基线。写 changed.list
#   assertions         本次需求改动里新增 / 改写的断言号（写 assertions.list）；无远端时 = 全部断言
#   covers [清单]      每条断言对照 test/check/<模块码>/covers.list：REUSE（脚本可复用）/ STALE（断言原文改了）/ NEW（没有脚本）
#   covers-write <模块码> <断言号> <脚本相对路径>
#                      登记一条断言脚本（指纹现算）；模块目录缺 run.sh 时从插件模板生成。
#                      同模块并发登记用目录锁 .covers.lock 串行，异常退出也释放
#   browser            打印浏览器环境（eval 使用）：PLAYWRIGHT_SKIP_BROWSER_GC=1 与 CC_BROWSER_CHANNEL
#                      （有系统 Chrome = chrome，没有 = 空，需先 install-browser）
#   install-browser    没有系统 Chrome 时用项目里的 playwright 安装 chromium
#   deps [深度]        依赖改动文件的文件（codegraph，缺省 2 层；未安装则跳过）
#   rerun [模块码...]  重跑检测脚本（不给模块码 = 全部模块）；任一失败退出码 1。
#                      每个脚本硬超时 CC_CHECK_TIMEOUT 秒（缺省 60），超时连同子进程一起杀掉，串行执行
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

case "$SUB" in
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
    D="$CC/test/check/$MOD"
    mkdir -p "$D"
    LOCK="$D/.covers.lock"
    CV="$D/covers.list"
    LOCKED=0
    covers_unlock() {
      rm -f "$CV.tmp.$$"
      if [ "$LOCKED" = 1 ]; then rmdir "$LOCK" 2>/dev/null || true; LOCKED=0; fi
    }
    trap 'covers_unlock' EXIT
    trap 'covers_unlock; exit 130' INT
    trap 'covers_unlock; exit 143' TERM
    trap 'covers_unlock; exit 129' HUP
    TRIES=0
    while :; do
      if mkdir "$LOCK" 2>/dev/null; then LOCKED=1; break; fi
      TRIES=$((TRIES + 1))
      if [ "$TRIES" -gt 300 ]; then
        echo "covers.list 被占用超过 30 秒：${LOCK}（确认没有其它登记在进行后删除该目录）"
        exit 3
      fi
      sleep 0.1
    done
    if [ ! -f "$D/run.sh" ] && [ -f "$RUNNER_TEMPLATE" ]; then
      cp "$RUNNER_TEMPLATE" "$D/run.sh"
      chmod +x "$D/run.sh"
    fi
    FP="$(fingerprint_of "$ID")"
    {
      if [ -f "$CV" ]; then awk -F'\t' -v id="$ID" '$1 != id' "$CV"; fi
      printf '%s\t%s\t%s\n' "$ID" "$FP" "$SCRIPT"
    } | LC_ALL=C sort > "$CV.tmp.$$"
    mv "$CV.tmp.$$" "$CV"
    covers_unlock
    echo "COVERS-WRITE $ID → $MOD/covers.list 指纹=$FP 脚本=$SCRIPT"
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
    export PLAYWRIGHT_SKIP_BROWSER_GC=1
    TOTAL=0
    FAILED=0
    if [ $# -gt 0 ]; then
      for M in "$@"; do
        M="${M//,/ }"
        for X in $M; do
          if [ -f "$CC/test/check/$X/run.sh" ]; then printf '%s\n' "$CC/test/check/$X/run.sh"; fi
        done
      done | LC_ALL=C sort -u > "$RUN/.rerun.tmp"
    else
      find "$CC/test/check" -mindepth 2 -maxdepth 2 -type f -name run.sh 2>/dev/null | LC_ALL=C sort > "$RUN/.rerun.tmp" || true
    fi
    while IFS= read -r R; do
      [ -f "$R" ] || continue
      TOTAL=$((TOTAL + 1))
      NAME="$(basename "$(dirname "$R")")"
      if OUT="$(cd "$ROOT" && bash "$R" 2>&1)"; then
        echo "=== $NAME PASS"
        printf '%s\n' "$OUT" | grep -E '^FLAKY ' || true
      else
        FAILED=$((FAILED + 1))
        echo "=== $NAME FAIL"
        printf '%s\n' "$OUT"
      fi
    done < "$RUN/.rerun.tmp"
    rm -f "$RUN/.rerun.tmp"
    echo "RERUN modules=$TOTAL failed=$FAILED"
    if [ "$FAILED" -gt 0 ]; then exit 1; fi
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

  verify)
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
    case "$RES" in
      符合) echo "检测：符合 · 范围：$(state_get scope) · 指纹：$FP · $(state_get date)"; exit 0 ;;
      *) echo "检测：$RES"; exit 2 ;;
    esac
    ;;

  *)
    echo "用法: bash check-scope.sh scope | assertions | covers [清单] | covers-write <模块码> <断言号> <脚本> | browser | install-browser | deps [深度] | rerun [模块码...] | pass [范围] | fail <n> [说明] | verify"
    exit 64
    ;;
esac
