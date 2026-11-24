#!/usr/bin/env bash
# cc-code Plugin - 团队协作的确定性小工具（零 LLM，只读，不改任何文件）
# 用法: bash team-check.sh <子命令> [参数]   项目根取 cwd（需含 .cc-code/）
#   author
#       打印作者码（git 邮箱 @ 前部分，小写，只留字母数字；取不到用 user.name）
#   collide <主干引用>
#       对比「当前分支」与主干，查本分支新增的编号是否被主干占用、规范文件与名单是否被改。
#         COLLIDE <序列> <编号> | 本分支新增，主干已存在同号
#         GUARD <项> | <说明>
#         CHECK=ok|fail items=N
#   role <维护者|设计负责人|上线负责人>
#       读 .cc-code/team.md，判断本机 git 邮箱是否在该角色名单里。
#         ROLE=ok|denied|open      open=没有 team.md（不设防）
#   version
#       只升不降判定：比较插件版本与项目版本戳（按 x.y.z 数字逐段比）。
#         VERSION_CMP=newer|same|older|none   plugin 相对 project：newer=插件更新
# 退出码: 0 正常 / 1 collide 有问题或 role=denied / 4 非 cc-code 项目
set -euo pipefail

SUB="${1:-}"
[ $# -gt 0 ] && shift

ROOT="$(pwd)"
CC="$ROOT/.cc-code"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# 1.26.0：场域档案快照（作者码 / 分支格式可配；缺失时用原默认）
PROFILE_ENV="$CC/.runtime/profile.env"
CC_CODE_AUTHOR_CODE=""
CC_CODE_BRANCH_FORMAT=""
if [ -f "$PROFILE_ENV" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$PROFILE_ENV" 2>/dev/null || true
  set +a
fi

author_code() {
  local mail name code
  if [ -n "${CC_CODE_AUTHOR_CODE:-}" ]; then printf '%s' "$CC_CODE_AUTHOR_CODE"; return 0; fi
  mail="$(git config user.email 2>/dev/null || true)"
  name="$(git config user.name 2>/dev/null || true)"
  code="$(printf '%s' "${mail%%@*}" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')"
  if [ -z "$code" ]; then
    code="$(printf '%s' "$name" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')"
  fi
  printf '%s' "${code:-unknown}"
}

ver_cmp() {
  # 按 x.y.z 数字逐段比。输出 newer（$1 更新）/ same / older
  local a="$1" b="$2" i x y
  local -a A B
  IFS='.' read -r -a A <<< "$a"
  IFS='.' read -r -a B <<< "$b"
  for i in 0 1 2 3; do
    x="${A[$i]:-0}"; y="${B[$i]:-0}"
    x="${x//[^0-9]/}"; y="${y//[^0-9]/}"
    x="${x:-0}"; y="${y:-0}"
    if [ "$((10#$x))" -gt "$((10#$y))" ]; then echo newer; return; fi
    if [ "$((10#$x))" -lt "$((10#$y))" ]; then echo older; return; fi
  done
  echo same
}

case "$SUB" in
  author)
    author_code; echo
    exit 0 ;;

  version)
    PJ="$HERE/../.claude-plugin/plugin.json"
    PV="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$PJ" 2>/dev/null | head -1)"
    ST="$CC/.cc-code_version"
    if [ ! -f "$ST" ]; then
      echo "PLUGIN=${PV:-unknown}"
      echo "PROJECT=无"
      echo "VERSION_CMP=none"
      exit 0
    fi
    SV="$(head -1 "$ST" | tr -d '[:space:]')"
    echo "PLUGIN=${PV:-unknown}"
    echo "PROJECT=$SV"
    echo "VERSION_CMP=$(ver_cmp "${PV:-0}" "${SV:-0}")"
    exit 0 ;;
esac

if [ ! -d "$CC" ]; then
  echo "团队检查：不适用（当前目录没有 .cc-code/）"
  exit 4
fi

case "$SUB" in
  branch)
    echo "team-check.sh branch 已于 1.30.0 退役：全流程零 git 动作，不切、不建任务分支，就在当前分支开发"
    exit 3 ;;

  collide)
    BASE="${1:-}"
    [ -n "$BASE" ] || { echo "用法: team-check.sh collide <主干引用，如 master>"; exit 3; }
    git rev-parse --verify --quiet "$BASE" >/dev/null || { echo "CHECK=fail items=1"; echo "GUARD 主干引用 | 找不到 $BASE"; exit 1; }
    MB="$(git merge-base HEAD "$BASE" 2>/dev/null || true)"
    [ -n "$MB" ] || { echo "CHECK=fail items=1"; echo "GUARD 对照 | 本分支与 $BASE 没有共同祖先"; exit 1; }

    N=0
    TMP="$(mktemp -d)"
    trap 'rm -rf "$TMP"' EXIT

    ids_of() {
      # $1=引用  $2=文件相对路径 → 输出该文件里出现的编号（每行一个，去重）
      git show "$1:$2" 2>/dev/null | grep -oE '(^|[^A-Za-z0-9_-])(A-[A-Za-z0-9]+-[0-9]+|T-[A-Za-z0-9]+-[0-9]+|U-[A-Za-z0-9]+\.[0-9]+\.[ilsem]|M[0-9]+|[A-Z]{2,3})([^A-Za-z0-9_-]|$)' 2>/dev/null \
        | sed -E 's/^[^A-Za-z0-9]//; s/[^A-Za-z0-9]$//' | sort -u || true
    }

    # 模块清单里的「模块码」：prd.md 模块清单表第一列
    codes_of() {
      git show "$1:.cc-code/active/prd.md" 2>/dev/null \
        | awk -F'|' '/^\| *[A-Z][A-Za-z0-9]* *\|/ { gsub(/ /,"",$2); if ($2 ~ /^(M[0-9]+|[A-Z]{2,3})$/) print $2 }' | sort -u || true
    }

    codes_of "$BASE" > "$TMP/base.codes"
    codes_of HEAD    > "$TMP/head.codes"
    codes_of "$MB"   > "$TMP/mb.codes"
    comm -13 "$TMP/mb.codes" "$TMP/head.codes" > "$TMP/mine.codes" || true
    while IFS= read -r c; do
      [ -n "$c" ] || continue
      if grep -qxF "$c" "$TMP/base.codes"; then
        echo "COLLIDE 模块码 $c | 本分支新增，主干已存在同号"
        N=$((N+1))
      fi
    done < "$TMP/mine.codes"

    # 页码：ux.md 页面清单「页码」列（第 3 列，表头为「页章号 | 页码 | 页面」）
    pagecodes_of() {
      git show "$1:.cc-code/active/ux.md" 2>/dev/null \
        | awk -F'|' '/^\| *(§|第)?[一二三四五六七八九十0-9]+ *\|/ { gsub(/ /,"",$3); if ($3 ~ /^[A-Z]{2,3}$/) print $3 }' | sort -u || true
    }
    pagecodes_of "$BASE" > "$TMP/base.pcodes"
    pagecodes_of "$MB"   > "$TMP/mb.pcodes"
    pagecodes_of HEAD    > "$TMP/head.pcodes"
    comm -13 "$TMP/mb.pcodes" "$TMP/head.pcodes" > "$TMP/mine.pcodes" || true
    while IFS= read -r c; do
      [ -n "$c" ] || continue
      if grep -qxF "$c" "$TMP/base.pcodes"; then
        echo "COLLIDE 页码 $c | 本分支新增，主干已存在同号"
        N=$((N+1))
      fi
    done < "$TMP/mine.pcodes"

    # 1.23.0 起 tasks.md 为各人本机文件（不入 git），T 号撞号检查随之移除；A / U 检查保留
    for F in .cc-code/active/prd.md .cc-code/active/ux.md; do
      ids_of "$BASE" "$F" | grep -E '^(A-|T-|U-)' > "$TMP/b.ids" || true
      ids_of "$MB"   "$F" | grep -E '^(A-|T-|U-)' > "$TMP/m.ids" || true
      ids_of HEAD    "$F" | grep -E '^(A-|T-|U-)' > "$TMP/h.ids" || true
      comm -13 "$TMP/m.ids" "$TMP/h.ids" > "$TMP/mine.ids" || true
      comm -12 "$TMP/mine.ids" "$TMP/b.ids" > "$TMP/hit.ids" || true
      while IFS= read -r id; do
        [ -n "$id" ] || continue
        case "$id" in A-*) S="A 断言" ;; T-*) S="T 任务" ;; U-*) S="U 交互" ;; *) S="编号" ;; esac
        echo "COLLIDE $S $id | 本分支新增，主干已存在同号（文件 ${F#.cc-code/active/}）"
        N=$((N+1))
      done < "$TMP/hit.ids"
    done

    ME_MAIL="$(git config user.email 2>/dev/null || true)"
    SPEC_CHANGED="$(git diff --name-only "$MB" HEAD -- CLAUDE.md AGENTS.md .cc-code/active/Agent.md .cc-code/.cc-code_version 2>/dev/null || true)"
    TEAM_CHANGED="$(git diff --name-only "$MB" HEAD -- .cc-code/team.md 2>/dev/null || true)"

    TEAM_BASE="$(git show "$BASE:.cc-code/team.md" 2>/dev/null || true)"
    in_role() {
      # $1=团队名单文本 $2=角色 → 本机邮箱是否在该角色行
      printf '%s\n' "$1" | awk -F'|' -v r="$2" -v m="$ME_MAIL" '
        $0 ~ /^\|/ { gsub(/ /,"",$2); if ($2==r) { if (index(tolower($0), tolower(m))>0 && m!="") { ok=1 } } }
        END { exit(ok?0:1) }'
    }

    if [ -n "$SPEC_CHANGED" ]; then
      if [ -z "$TEAM_BASE" ]; then
        :
      elif ! in_role "$TEAM_BASE" "维护者"; then
        echo "GUARD 规范文件 | 本分支改动了 $(printf '%s' "$SPEC_CHANGED" | tr '\n' ' ')，而你（${ME_MAIL}）不在主干名单的「维护者」里"
        N=$((N+1))
      fi
    fi
    if [ -n "$TEAM_CHANGED" ]; then
      if [ -z "$TEAM_BASE" ]; then
        :
      elif ! in_role "$TEAM_BASE" "维护者"; then
        echo "GUARD 团队名单 | 本分支改动了 team.md，而你（${ME_MAIL}）不在主干名单的「维护者」里"
        N=$((N+1))
      fi
    fi

    if [ "$N" -eq 0 ]; then
      echo "CHECK=ok items=0"
      exit 0
    fi
    echo "CHECK=fail items=$N"
    exit 1 ;;

  role)
    R="${1:-}"
    [ -n "$R" ] || { echo "用法: team-check.sh role <维护者|设计负责人|上线负责人>"; exit 3; }
    TM="$CC/team.md"
    if [ ! -f "$TM" ]; then
      echo "ROLE=open（没有 team.md，不设防）"
      exit 0
    fi
    MAIL="$(git config user.email 2>/dev/null || true)"
    if awk -F'|' -v r="$R" -v m="$MAIL" '
         /^\|/ { gsub(/ /,"",$2); if ($2==r && m!="" && index(tolower($0), tolower(m))>0) ok=1 }
         END { exit(ok?0:1) }' "$TM"; then
      echo "ROLE=ok（${MAIL} 在「${R}」名单里）"
      exit 0
    fi
    echo "ROLE=denied（${MAIL} 不在「${R}」名单里，找名单上的人处理）"
    exit 1 ;;

  *)
    echo "用法: team-check.sh author | version | collide <主干> | role <角色>"
    exit 3 ;;
esac
