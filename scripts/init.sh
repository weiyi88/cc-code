#!/usr/bin/env bash
# cc-code 初始化（零 LLM，零删除）。用法: bash init.sh [--dry-run] [项目根，缺省当前目录]
#   建 .cc-code/ 目录 → 没有 .cc-code/profile.json 就写入空对象 {}（默认值随插件） → 写入口 .cc-code/CLAUDE.md 并注入宪法 → 根 CLAUDE.md 引入它（不覆盖已有内容）
#   → .gitignore 补本机文件（含 node_modules/） → .claude/settings.json 合并权限白名单 → 盖版本戳 → 生成 status.md
# 输出 KEY=VALUE 行；--dry-run 只读预览且不写任何文件；退出码 0 成功 / 3 项目版本比插件新（只升不降）/ 2 环境不满足
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN="$(cd "$HERE/.." && pwd)"
DRY_RUN=0
ROOT_ARG=""
for arg in "$@"; do
  case "$arg" in
    -h|--help) echo "用法: bash init.sh [--dry-run] [项目根，缺省当前目录]"; exit 0 ;;
    --dry-run) DRY_RUN=1 ;;
    -*) echo "ERROR=未知参数 $arg（用法: bash init.sh [--dry-run] [项目根]）"; exit 2 ;;
    *) if [ -n "$ROOT_ARG" ]; then echo "ERROR=参数过多：$arg"; exit 2; fi; ROOT_ARG="$arg" ;;
  esac
done
if [ -n "$ROOT_ARG" ] && [ ! -d "$ROOT_ARG" ]; then echo "ERROR=目录不存在：$ROOT_ARG"; exit 2; fi
ROOT="$(cd "${ROOT_ARG:-$(pwd)}" && pwd)"
CC="$ROOT/.cc-code"
STAMP="$CC/.cc-code_version"

command -v node >/dev/null 2>&1 || { echo "ERROR=需要 node"; exit 2; }

PV="$(node -e 'process.stdout.write(require(process.argv[1]).version)' "$PLUGIN/.claude-plugin/plugin.json")"

ver_cmp() {
  node -e '
    const [a, b] = process.argv.slice(1).map(v => v.split(".").map(n => parseInt(n, 10) || 0));
    for (let i = 0; i < 3; i++) { if ((a[i]||0) > (b[i]||0)) { console.log("newer"); process.exit(0) } if ((a[i]||0) < (b[i]||0)) { console.log("older"); process.exit(0) } }
    console.log("same")' "$1" "$2"
}

MODE="new"
if [ -f "$STAMP" ]; then
  SV="$(head -1 "$STAMP" | tr -d '[:space:]')"
  case "$(ver_cmp "$PV" "$SV")" in
    older) echo "ERROR=项目版本 $SV 比本机插件 $PV 新，先更新插件"; exit 3 ;;
    same) MODE="current" ;;
    newer) MODE="upgrade" ;;
  esac
fi

if [ "$DRY_RUN" = 1 ]; then
  if [ -f "$CC/profile.json" ]; then PROFILE_LINE="PROFILE_INIT=exists"; else PROFILE_LINE="PROFILE_INIT=create"; fi
else
  mkdir -p "$CC/prd" "$CC/test/check" "$CC/plans" "$CC/.runtime"
  PROFILE_LINE="$(CC_ROOT="$ROOT" node "$HERE/profile.mjs" init 2>/dev/null || true)"
  [ -n "$PROFILE_LINE" ] || PROFILE_LINE="PROFILE_INIT=failed"
  cp "$PLUGIN/templates/CLAUDE.md" "$CC/CLAUDE.md"
  node "$HERE/inject-constitution.mjs" "$PLUGIN/CLAUDE.md" "$CC/CLAUDE.md" >/dev/null
fi

IMPORT_LINE="@.cc-code/CLAUDE.md"
if [ ! -f "$ROOT/CLAUDE.md" ]; then
  if [ "$DRY_RUN" = 1 ]; then ROOT_CLAUDE="create"; else ROOT_CLAUDE="created"; printf '# CLAUDE.md\n\n%s\n' "$IMPORT_LINE" > "$ROOT/CLAUDE.md"; fi
elif grep -qxF "$IMPORT_LINE" "$ROOT/CLAUDE.md"; then
  ROOT_CLAUDE="kept"
else
  if [ "$DRY_RUN" = 1 ]; then ROOT_CLAUDE="append"; else ROOT_CLAUDE="appended"; printf '\n%s\n' "$IMPORT_LINE" >> "$ROOT/CLAUDE.md"; fi
fi

GI="$ROOT/.gitignore"
if [ "$DRY_RUN" != 1 ]; then touch "$GI"; fi
ADDED=0
for line in ".cc-code/.runtime/" ".cc-code/status.md" ".codegraph/" "node_modules/"; do
  bare="${line%/}"
  bare="${bare#/}"
  if [ -f "$GI" ] && grep -qxE "/?${bare//./\\.}/?" "$GI"; then
    continue
  fi
  ADDED=$((ADDED + 1))
  if [ "$DRY_RUN" != 1 ]; then printf '%s\n' "$line" >> "$GI"; fi
done

if [ "$DRY_RUN" != 1 ]; then mkdir -p "$ROOT/.claude"; fi
node -e '
  const fs = require("fs");
  const file = process.argv[1];
  const dry = process.argv[2] === "dry";
  const want = ["Skill(cc-code:agent-mvp)", "Skill(cc-code:agent-feature)", "Skill(cc-code:agent-uiux)", "Skill(cc-code:check-fix)"];
  const wildcard = pattern => new RegExp("^" + pattern.split("*").map(s => s.replace(/[.+^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
  const covered = (rule, rules) => rules.some(r => r === rule || (r.includes("*") && wildcard(r).test(rule)));
  let cfg = {};
  if (fs.existsSync(file)) {
    try { cfg = JSON.parse(fs.readFileSync(file, "utf8")); } catch { console.log("SETTINGS=skipped（.claude/settings.json 不是合法 JSON，未改动）"); process.exit(0); }
  }
  cfg.permissions = cfg.permissions || {};
  const allow = Array.isArray(cfg.permissions.allow) ? cfg.permissions.allow : [];
  const guarded = ["deny", "ask"].flatMap(k => Array.isArray(cfg.permissions[k]) ? cfg.permissions[k] : []);
  const add = want.filter(r => !covered(r, allow) && !covered(r, guarded));
  cfg.permissions.allow = [...allow, ...add];
  if (add.length && !dry) fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + "\n");
  console.log(`SETTINGS=${add.length ? (dry ? "add " : "added ") + add.length : "kept"}`);
' "$ROOT/.claude/settings.json" "$([ "$DRY_RUN" = 1 ] && echo dry || echo run)"

if [ "$DRY_RUN" != 1 ]; then
  printf '%s\n' "$PV" > "$STAMP"
  (cd "$ROOT" && node "$HERE/state.mjs" render >/dev/null)
fi

CODE="empty"
if git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  N="$(git -C "$ROOT" ls-files | { grep -v -e '^\.cc-code/' -e '^\.claude/' -e '^CLAUDE\.md$' -e '^\.gitignore$' || true; } | wc -l | tr -d ' ')"
  [ "$N" -gt 0 ] && CODE="existing"
else
  N="$(find "$ROOT" -mindepth 1 -maxdepth 1 ! -name '.*' ! -name 'CLAUDE.md' | wc -l | tr -d ' ')"
  [ "$N" -gt 0 ] && CODE="existing"
fi

if ! command -v codegraph >/dev/null 2>&1; then
  CG="absent"
elif [ -d "$ROOT/.codegraph" ]; then
  CG="ready"
else
  CG="not-indexed"
fi

PRD="none"
[ -f "$CC/prd/_index.md" ] && PRD="exists"

if [ "$DRY_RUN" = 1 ]; then echo "INIT=dry-run"; else echo "INIT=ok"; fi
echo "MODE=$MODE"
echo "VERSION=$PV"
echo "ROOT_CLAUDE=$ROOT_CLAUDE"
echo "GITIGNORE_ADDED=$ADDED"
echo "CODE=$CODE"
echo "PRD=$PRD"
echo "CODEGRAPH=$CG"
echo "$PROFILE_LINE"
